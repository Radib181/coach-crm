import "server-only";
import type { Db } from "./db";
import { currentDepth, logEvent, withDepth } from "./events";
import { addTag, moveContactToStage, removeTag } from "./contacts";
import { appUrl, enrollInSequence, getSettings } from "./email-engine";
import { sendEmail } from "./email";
import { merge } from "./email-render";
import { TRIGGERS, linearToFlow, nextNodes, type Action, type Condition, type Flow, type Trigger } from "./automation-types";

/**
 * Automation engine. logEvent() calls runTriggers() for every contact event;
 * each matching active automation starts a run that walks its flow from the
 * trigger: an "If" step follows its Yes or No connection, every other step
 * follows all of its outgoing connections. A Wait parks that path; the
 * background worker resumes it when due.
 */

type AutomationRow = { id: number; name: string; trigger: Trigger; run_once: boolean };
type Contact = { id: number; email: string; first_name: string; last_name: string; lifecycle: string; email_status: string; tags: string[] };
/** One line per step a contact passed through. `node` lets the canvas count and highlight it. */
type LogEntry = { node: string; kind: "trigger" | "condition" | "action" | "missing"; action: string; ok: boolean; note: string; at: string };

const MAX_STEPS_PER_PASS = 200;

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
    "select id, name, trigger, run_once from automations where active and trigger->>'type' = $1 order by id",
    [triggerType],
  );
  for (const a of autos.filter((x) => matches(x.trigger, payload))) {
    if (a.run_once) {
      // "Skipped" runs (stopped at an If before any action) don't count, so the
      // contact still gets the flow once they qualify.
      const [prior] = await db.query(
        "select 1 from automation_runs where automation_id = $1 and contact_id = $2 and parent_run_id is null and status <> 'skipped' limit 1",
        [a.id, contactId],
      );
      if (prior) continue;
    }
    const [run] = await db.query<{ id: number }>(
      "insert into automation_runs (automation_id, contact_id, cursor) values ($1, $2, $3::jsonb) returning id",
      [a.id, contactId, JSON.stringify(["@trigger"])],
    );
    await executeRun(db, run.id, currentDepth() + 1);
  }
}

type RunRow = {
  id: number; step_index: number; cursor: string[] | null; parent_run_id: number | null; contact_id: number; automation_id: number;
  name: string; active: boolean; graph: Flow | null; trigger: Trigger; conditions: Condition[]; actions: Action[]; acted: boolean;
};

/** Walks the flow from the run's cursor until every path finishes, fails or reaches a Wait. */
async function executeRun(db: Db, runId: number, depth: number) {
  const [run] = await db.query<RunRow>(
    `select r.id, r.step_index, r.cursor, r.parent_run_id, r.contact_id, r.automation_id,
            a.name, a.active, a.graph, a.trigger, a.conditions, a.actions,
            r.log @> '[{"kind":"action"}]'::jsonb as acted
       from automation_runs r join automations a on a.id = r.automation_id where r.id = $1`,
    [runId],
  );
  if (!run) return;
  if (!run.active) {
    // Turned off while this run was waiting: stop rather than act on a paused rule.
    await db.query("update automation_runs set status = 'stopped', next_run_at = null, updated_at = now() where id = $1", [runId]);
    return;
  }
  const flow = run.graph ?? linearToFlow(run.trigger, run.conditions, run.actions);
  const byId = new Map(flow.nodes.map((n) => [n.id, n]));
  const triggerId = flow.nodes.find((n) => n.kind === "trigger")?.id ?? "t";
  const now = () => new Date().toISOString();
  const append = (e: Omit<LogEntry, "at">) =>
    db.query("update automation_runs set log = log || $2::jsonb, updated_at = now() where id = $1", [runId, JSON.stringify([{ ...e, at: now() }])]);

  // Runs from before the canvas have no cursor: resume at their old step number (node "a<step>").
  const queue = (run.cursor ?? [run.step_index > 0 ? `a${run.step_index}` : "@trigger"]).map((id) => (id === "@trigger" ? triggerId : id));
  let acted = run.acted;
  let steps = 0;

  while (queue.length) {
    if (++steps > MAX_STEPS_PER_PASS) break;
    const id = queue.shift()!;
    const node = byId.get(id);
    if (!node) {
      await append({ node: id, kind: "missing", action: "missing", ok: false, note: "this step was removed from the flow" });
      continue;
    }
    if (node.kind === "trigger") {
      await append({ node: id, kind: "trigger", action: node.data.type, ok: true, note: "started" });
      queue.push(...nextNodes(flow, id, "out"));
      continue;
    }
    const contact = await loadContact(db, run.contact_id);
    if (!contact) return; // contact deleted; the run row is cascaded away

    if (node.kind === "condition") {
      const yes = passes([node.data], contact);
      await append({ node: id, kind: "condition", action: node.data.type, ok: true, note: yes ? "yes" : "no" });
      queue.push(...nextNodes(flow, id, yes ? "yes" : "no"));
      continue;
    }

    const action = node.data;
    if (!acted && !run.parent_run_id) {
      await logEvent(db, run.contact_id, "automation.started", { automation: run.name, automation_id: run.automation_id });
    }
    acted = true;
    if (action.type === "wait") {
      await append({ node: id, kind: "action", action: "wait", ok: true, note: `waiting ${action.hours}h` });
      const after = nextNodes(flow, id, "out");
      const due = "now() + make_interval(secs => $2::float8 * 3600)";
      if (!queue.length) {
        await db.query(`update automation_runs set status = 'waiting', cursor = $3::jsonb, next_run_at = ${due}, updated_at = now() where id = $1`, [runId, action.hours, JSON.stringify(after)]);
        return;
      }
      if (after.length) {
        // Other branches carry on now; this one resumes later as its own run.
        await db.query(
          `insert into automation_runs (automation_id, contact_id, status, cursor, next_run_at, parent_run_id)
           values ($3, $4, 'waiting', $5::jsonb, ${due}, $1)`,
          [runId, action.hours, run.automation_id, run.contact_id, JSON.stringify(after)],
        );
      }
      continue;
    }
    try {
      const note = await withDepth(depth, () => perform(db, action, contact, run.name, run.automation_id));
      await append({ node: id, kind: "action", action: action.type, ok: true, note });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await append({ node: id, kind: "action", action: action.type, ok: false, note: msg });
      await db.query("update automation_runs set status = 'failed', error = $2, cursor = $3::jsonb, next_run_at = null, updated_at = now() where id = $1", [runId, msg, JSON.stringify([id])]);
      return;
    }
    queue.push(...nextNodes(flow, id, "out"));
  }
  await db.query(
    "update automation_runs set status = $2, cursor = null, next_run_at = null, updated_at = now() where id = $1",
    [runId, acted || run.parent_run_id ? "completed" : "skipped"],
  );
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
