import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Db } from "./db";
import { logEvent } from "./events";
import { sendEmail } from "./email";
import { bodyToHtml, bodyToText, footerText, merge, wrapHtml } from "./email-render";

/**
 * Email engine: sequences, broadcasts, rendering, tracking links and the send
 * queue. The background worker (worker.ts) calls processEmailQueue() every 15 s.
 */

export const appUrl = () => (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

export type EmailSettings = { business_name: string; address: string; notify_email: string; secret: string };

export async function getSettings(db: Db): Promise<EmailSettings> {
  const rows = await db.query<{ key: string; value: string }>("select key, value from settings");
  const s = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return { business_name: s.business_name ?? "My Coaching", address: s.address ?? "", notify_email: s.notify_email ?? "", secret: s.secret ?? "" };
}

// ---------- signed tokens (unsubscribe + click links can't be forged) ----------

const sig = (secret: string, value: string) => createHmac("sha256", secret).update(value).digest("base64url").slice(0, 22);

function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a), bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export const unsubscribeToken = (secret: string, contactId: number) => `${contactId}.${sig(secret, `unsub:${contactId}`)}`;

export function verifyUnsubscribeToken(secret: string, token: string) {
  const [id, s] = token.split(".");
  const n = Number(id);
  return Number.isInteger(n) && s && safeEqual(s, sig(secret, `unsub:${n}`)) ? n : null;
}

export const clickSig = (secret: string, sendId: number, url: string) => sig(secret, `click:${sendId}:${url}`);

// ---------- sequences ----------

/** Called when a tag is added: enroll in every active sequence that tag triggers. */
export async function enrollForTag(db: Db, contactId: number, tag: string) {
  const seqs = await db.query<{ id: number }>("select id from sequences where active and trigger_tag = $1", [tag]);
  for (const s of seqs) await enrollInSequence(db, contactId, s.id);
}

/**
 * Starts one sequence for a contact (no-op if they were ever enrolled before).
 * Returns a short reason when nothing happened, for automation run logs.
 */
export async function enrollInSequence(db: Db, contactId: number, sequenceId: number): Promise<string> {
  const [s] = await db.query<{ name: string; active: boolean; first_delay: number | null; subscribed: boolean }>(
    `select s.name, s.active,
            (select delay_hours from sequence_steps st where st.sequence_id = s.id order by position limit 1) as first_delay,
            (select email_status = 'subscribed' from contacts where id = $2) as subscribed
       from sequences s where s.id = $1`,
    [sequenceId, contactId],
  );
  if (!s) return "sequence no longer exists";
  if (!s.active) return `"${s.name}" is paused`;
  if (s.first_delay === null) return `"${s.name}" has no emails`;
  if (!s.subscribed) return "contact is unsubscribed";
  const rows = await db.query(
    `insert into enrollments (sequence_id, contact_id, next_run_at)
     values ($1, $2, now() + make_interval(secs => $3::float8 * 3600)) on conflict do nothing returning id`,
    [sequenceId, contactId, s.first_delay],
  );
  if (!rows.length) return `already in "${s.name}"`;
  await logEvent(db, contactId, "sequence.enrolled", { sequence: s.name, sequence_id: sequenceId });
  return `started "${s.name}"`;
}

/** Unsubscribe everywhere: mark the contact, stop sequences, drop queued emails. */
export async function unsubscribeContact(db: Db, contactId: number, via: string) {
  const changed = await db.query(
    "update contacts set email_status = 'unsubscribed', updated_at = now() where id = $1 and email_status <> 'unsubscribed' returning id",
    [contactId],
  );
  await db.query("update enrollments set status = 'stopped', next_run_at = null where contact_id = $1 and status = 'active'", [contactId]);
  await db.query("update email_sends set status = 'skipped', error = 'unsubscribed' where contact_id = $1 and status = 'queued'", [contactId]);
  if (changed.length) await logEvent(db, contactId, "email.unsubscribed", { via });
}

/** Move due enrollments forward: queue the current step's email, schedule the next. */
async function advanceEnrollments(db: Db) {
  const due = await db.query<{ id: number; contact_id: number; sequence_id: number; step_index: number; email_status: string; name: string }>(
    `select e.id, e.contact_id, e.sequence_id, e.step_index, c.email_status, s.name
       from enrollments e join contacts c on c.id = e.contact_id join sequences s on s.id = e.sequence_id
      where e.status = 'active' and e.next_run_at <= now() and s.active
      order by e.next_run_at limit 200`,
  );
  for (const e of due) {
    if (e.email_status !== "subscribed") {
      await db.query("update enrollments set status = 'stopped', next_run_at = null where id = $1", [e.id]);
      continue;
    }
    const steps = await db.query<{ id: number; subject: string; body: string; delay_hours: number }>(
      "select id, subject, body, delay_hours from sequence_steps where sequence_id = $1 order by position",
      [e.sequence_id],
    );
    const step = steps[e.step_index];
    if (step) {
      await db.query("insert into email_sends (contact_id, step_id, subject, body) values ($1,$2,$3,$4)", [e.contact_id, step.id, step.subject, step.body]);
    }
    const next = steps[e.step_index + 1];
    if (next) {
      await db.query(
        "update enrollments set step_index = step_index + 1, next_run_at = now() + make_interval(secs => $2::float8 * 3600) where id = $1",
        [e.id, next.delay_hours],
      );
    } else {
      await db.query("update enrollments set step_index = $2, status = 'completed', next_run_at = null where id = $1", [e.id, steps.length]);
      await logEvent(db, e.contact_id, "sequence.completed", { sequence: e.name, sequence_id: e.sequence_id });
    }
  }
  return due.length;
}

// ---------- broadcasts ----------

export async function segmentSize(db: Db, tag: string | null) {
  const [r] = await db.query<{ n: number }>(
    `select count(*)::int as n from contacts c where c.email_status = 'subscribed'
       ${tag ? "and exists (select 1 from contact_tags ct join tags t on t.id = ct.tag_id where ct.contact_id = c.id and t.name = $1)" : ""}`,
    tag ? [tag] : [],
  );
  return r.n;
}

export async function createBroadcast(db: Db, b: { subject: string; body: string; tag: string | null }) {
  const [row] = await db.query<{ id: number }>(
    "insert into broadcasts (subject, body, segment_tag) values ($1,$2,$3) returning id",
    [b.subject, b.body, b.tag],
  );
  const queued = await db.query(
    `insert into email_sends (contact_id, broadcast_id, subject, body)
     select c.id, $1, $2, $3 from contacts c where c.email_status = 'subscribed'
       ${b.tag ? "and exists (select 1 from contact_tags ct join tags t on t.id = ct.tag_id where ct.contact_id = c.id and t.name = $4)" : ""}
     returning id`,
    b.tag ? [row.id, b.subject, b.body, b.tag] : [row.id, b.subject, b.body],
  );
  await db.query("update broadcasts set recipients = $2 where id = $1", [row.id, queued.length]);
  return { id: row.id, recipients: queued.length };
}

// ---------- sending ----------

type Contact = { id: number; email: string; first_name: string; last_name: string; email_status: string };

export function renderForContact(settings: EmailSettings, sendId: number | null, c: Contact, subject: string, body: string) {
  const base = appUrl();
  const unsubscribeUrl = `${base}/u/${unsubscribeToken(settings.secret, c.id)}`;
  const footer = { businessName: settings.business_name, address: settings.address, unsubscribeUrl };
  const merged = merge(body, c);
  const track = (url: string) =>
    sendId === null ? url : `${base}/e/c/${sendId}?u=${encodeURIComponent(url)}&s=${clickSig(settings.secret, sendId, url)}`;
  return {
    subject: merge(subject, c),
    html: wrapHtml(bodyToHtml(merged, track), footer, sendId === null ? undefined : `${base}/e/o/${sendId}`),
    text: bodyToText(merged) + footerText(footer),
    headers: {
      "List-Unsubscribe": `<${base}/api/unsubscribe/${unsubscribeToken(settings.secret, c.id)}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  };
}

async function sendQueued(db: Db) {
  const settings = await getSettings(db);
  const queue = await db.query<Contact & { send_id: number; subject: string; body: string; broadcast_id: number | null; step_id: number | null }>(
    `select s.id as send_id, s.subject, s.body, s.broadcast_id, s.step_id, c.id, c.email, c.first_name, c.last_name, c.email_status
       from email_sends s join contacts c on c.id = s.contact_id
      where s.status = 'queued' order by s.id limit 100`,
  );
  for (const q of queue) {
    // Claim the row first so two workers can never send it twice.
    const claimed = await db.query("update email_sends set status = 'sending' where id = $1 and status = 'queued' returning id", [q.send_id]);
    if (!claimed.length) continue;
    if (q.email_status !== "subscribed") {
      await db.query("update email_sends set status = 'skipped', error = 'unsubscribed' where id = $1", [q.send_id]);
      continue;
    }
    const msg = renderForContact(settings, q.send_id, q, q.subject, q.body);
    const res = await sendEmail({ to: q.email, ...msg });
    await db.query(
      `update email_sends set status = $2::text, html = $3, provider = $4, provider_id = $5, error = $6,
              subject = $7, sent_at = case when $2::text = 'sent' then now() end where id = $1`,
      [q.send_id, res.ok ? "sent" : "failed", msg.html, res.provider, res.id, res.error ?? null, msg.subject],
    );
    await logEvent(db, q.id, res.ok ? "email.sent" : "email.failed", {
      subject: msg.subject,
      send_id: q.send_id,
      provider: res.provider,
      error: res.error,
      kind: q.broadcast_id ? "broadcast" : q.step_id ? "sequence" : "automation",
    });
  }
  // Mark broadcasts finished once nothing is left in their queue.
  await db.query(
    `update broadcasts b set status = 'sent', sent_at = now()
      where b.status = 'sending' and not exists (select 1 from email_sends s where s.broadcast_id = b.id and s.status in ('queued','sending'))`,
  );
  return queue.length;
}

const g = globalThis as unknown as { __emailBusy?: boolean };

/** Runs one pass of the queue. Safe to call from anywhere; overlapping calls are skipped. */
export async function processEmailQueue(db: Db) {
  if (g.__emailBusy) return { advanced: 0, sent: 0, skipped: true };
  g.__emailBusy = true;
  try {
    const advanced = await advanceEnrollments(db);
    const sent = await sendQueued(db);
    return { advanced, sent, skipped: false };
  } finally {
    g.__emailBusy = false;
  }
}
