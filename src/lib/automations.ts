import "server-only";
import type { Db } from "./db";
import { currentDepth, logEvent, withDepth } from "./events";
import { addTag, moveContactToStage, removeTag } from "./contacts";
import { appUrl, enrollInSequence, getSettings } from "./email-engine";
import { sendEmail } from "./email";
import { merge } from "./email-render";
import { TRIGGERS, type Action, type Condition, type Trigger } from "./automation-types";

/**
 * Automation engine. logEvent() calls runTriggers() for every contact event;
 * matching active automations start a run that executes actions in order.
 * A "wait" action parks the run; the background worker resumes it when due.
 */

type AutomationRow = { id: number; name: string; trigger: Trigger; conditions: Condition[]; actions: Action[]; run_once: boolean };
type Contact = { id: number; email: string; first_name: string; last_name: string; lifecycle: string; email_status: string; tags: string[] };
type LogEntry = { step: number; action: string; ok: boolean; note: string; at: string };

const EVENT_TO_TRIGGER = Object.fromEntries(Object.entries(TRIGGERS).map(([k, v]) => [v.event, k])) as Record<string, Trigger["type"]>;

function matches(t: Trigger, p: Record<string, unknown>) {
  switch (t.type) {
    case "tag_added":
    case "tag_removed":
      return p.tag === t.tag;
    case "stage_changed":
      return p.stage === t.stage;
    case "form_submitted":
      return !t.funnel || p.funnel === t.funnel;
    case "contact_created":
      return !t.source || p.source === t.source;
    case "email_clicked":
      return true;
  }
}

async function loadContact(db: Db, id: number) {
  const [c] = await db.query<Contact>(
    `select c.id, c.email, c.first_name, c.last_name, c.lifecycle, c.email_status,
            coalesce(array_agg(t.name) filter (where t.name is not null), '{}') as tags
       from contacts c left join contact_tags ct on ct.contact_id = c.id left join tags t on t.id = ct.tag_id
      where c.id = $1 group by c.id`,
    [id],
  );
  return c ?? null;
}

function passes(conds: Condition[], c: Contact) {
  return conds.every((k) => {
    switch (k.type) {
      case "has_tag": return c.tags.includes(k.tag);
      case "not_has_tag": return !c.tags.includes(k.tag);
      case "lifecycle_is": return c.lifecycle === k.lifecycle;
      case "subscribed": return c.email_status === "subscribed";
    }
  });
}

/** Entry point from logEvent(). */
export async function runTriggers(db: Db, contactId: number, eventType: string, payload: Record<string, unknown>) {
  const triggerType = EVENT_TO_TRIGGER[eventType];
  if (!triggerType) return;
  const autos = await db.query<AutomationRow>(
    "select id, name, trigger, conditions, actions, run_once from automations where active and trigger->>'type' = $1 order by id",
    [triggerType],
  );
  const candidates = autos.filter((a) => matches(a.trigger, payload));
  if (!candidates.length) return;
  const contact = await loadContact(db, contactId);
  if (!contact) return;
  for (const a of candidates) {
    if (!passes(a.conditions, contact)) continue;
    if (a.run_once) {
      const [prior] = await db.query("select 1 from automation_runs where automation_id = $1 and contact_id = $2 limit 1", [a.id, contactId]);
      if (prior) continue;
    }
    const [run] = await db.query<{ id: number }>(
      "insert into automation_runs (automation_id, contact_id) values ($1, $2) returning id",
      [a.id, contactId],
    );
    await executeRun(db, run.id, currentDepth() + 1);
  }
}

/** Runs actions from the run's current step until it finishes, fails or hits a wait. */
async function executeRun(db: Db, runId: number, depth: number) {
  const [run] = await db.query<{ id: number; step_index: number; contact_id: number; automation_id: number; name: string; active: boolean; actions: Action[] }>(
    `select r.id, r.step_index, r.contact_id, r.automation_id, a.name, a.active, a.actions
       from automation_runs r join automations a on a.id = r.automation_id where r.id = $1`,
    [runId],
  );
  if (!run) return;
  if (!run.active) {
    // Turned off while this run was waiting: stop rather than act on a paused rule.
    await db.query("update automation_runs set status = 'stopped', next_run_at = null, updated_at = now() where id = $1", [runId]);
    return;
  }
  const append = (e: LogEntry) => db.query("update automation_runs set log = log || $2::jsonb, updated_at = now() where id = $1", [runId, JSON.stringify([e])]);

  if (run.step_index === 0) await logEvent(db, run.contact_id, "automation.started", { automation: run.name, automation_id: run.automation_id });

  for (let i = run.step_index; i < run.actions.length; i++) {
    const action = run.actions[i];
    if (action.type === "wait") {
      await append({ step: i, action: "wait", ok: true, note: `waiting ${action.hours}h`, at: new Date().toISOString() });
      await db.query(
        "update automation_runs set status = 'waiting', step_index = $2, next_run_at = now() + make_interval(secs => $3::float8 * 3600) where id = $1",
        [runId, i + 1, action.hours],
      );
      return;
    }
    const contact = await loadContact(db, run.contact_id);
    if (!contact) return; // contact deleted; run row is cascaded away
    try {
      const note = await withDepth(depth, () => perform(db, action, contact, run.name, run.automation_id));
      await append({ step: i, action: action.type, ok: true, note, at: new Date().toISOString() });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await append({ step: i, action: action.type, ok: false, note: msg, at: new Date().toISOString() });
      await db.query("update automation_runs set status = 'failed', error = $2, step_index = $3 where id = $1", [runId, msg, i]);
      return;
    }
  }
  await db.query("update automation_runs set status = 'completed', step_index = $2, next_run_at = null, updated_at = now() where id = $1", [runId, run.actions.length]);
}

async function perform(db: Db, a: Action, c: Contact, automationName: string, automationId: number): Promise<string> {
  switch (a.type) {
    case "add_tag":
      if (c.tags.includes(a.tag)) return `already tagged "${a.tag}"`;
      await addTag(db, c.id, a.tag);
      return `tagged "${a.tag}"`;
    case "remove_tag":
      return (await removeTag(db, c.id, a.tag)) ? `removed "${a.tag}"` : `didn't have "${a.tag}"`;
    case "move_stage":
      if (!(await moveContactToStage(db, c.id, { stageName: a.stage }))) throw new Error(`stage "${a.stage}" no longer exists`);
      return `moved to ${a.stage}`;
    case "set_lifecycle":
      await db.query("update contacts set lifecycle = $2, updated_at = now() where id = $1", [c.id, a.lifecycle]);
      return `lifecycle → ${a.lifecycle}`;
    case "start_sequence":
      return enrollInSequence(db, c.id, a.sequence_id);
    case "send_email":
      if (c.email_status !== "subscribed") return "skipped: contact is unsubscribed";
      await db.query("insert into email_sends (contact_id, automation_id, subject, body) values ($1,$2,$3,$4)", [c.id, automationId, a.subject, a.body]);
      return `queued "${merge(a.subject, c)}"`;
    case "notify": {
      const settings = await getSettings(db);
      const text = `${merge(a.message, c)}\n\n${c.first_name} ${c.last_name} <${c.email}>\n${appUrl()}/contacts/${c.id}`;
      if (!settings.notify_email) {
        console.log(`[notify] ${automationName}: ${text}`);
        return "logged to server console (set a notification email under Email → Sender details)";
      }
      const res = await sendEmail({ to: settings.notify_email, subject: `[CoachCRM] ${automationName}`, text, html: `<pre style="font:14px/1.5 sans-serif;white-space:pre-wrap">${text.replace(/[&<>]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[ch]!)}</pre>` });
      if (!res.ok) throw new Error(`notification failed: ${res.error}`);
      return `notified ${settings.notify_email}`;
    }
    case "webhook": {
      const res = await fetch(a.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          automation: automationName,
          contact: { id: c.id, email: c.email, first_name: c.first_name, last_name: c.last_name, lifecycle: c.lifecycle, tags: c.tags },
          sent_at: new Date().toISOString(),
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`webhook returned HTTP ${res.status}`);
      return `webhook HTTP ${res.status}`;
    }
    case "wait":
      return "";
  }
}

/** Worker hook: resume runs whose wait has elapsed. */
export async function resumeDueRuns(db: Db) {
  const due = await db.query<{ id: number }>(
    `update automation_runs set status = 'running'
      where id in (select id from automation_runs where status = 'waiting' and next_run_at <= now() order by next_run_at limit 100)
      returning id`,
  );
  for (const r of due) await executeRun(db, r.id, 1);
  return due.length;
}
