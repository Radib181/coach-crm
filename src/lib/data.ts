import "server-only";
import { connection } from "next/server";
import { getDb } from "./db";
import { linearToFlow, type Action, type Condition, type Flow, type Trigger } from "./automation-types";

// Every read awaits connection() so CRM pages always render fresh data at
// request time instead of being prerendered at build (Next 16 Cache Components).
// When login is added, call requireUser() here (see src/lib/auth.ts).
async function db() {
  await connection();
  return getDb();
}

// Public pages (the funnel) only: no session needed, still rendered per request.
async function publicDb() {
  await connection();
  return getDb();
}

export type ContactRow = {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  phone: string;
  source: string;
  lifecycle: string;
  email_status: string;
  created_at: string;
  tags: string[];
};

export async function listContacts(opts: { q?: string; tag?: string; limit?: number } = {}) {
  const d = await db();
  const params: unknown[] = [];
  const where: string[] = [];
  if (opts.q) {
    params.push(`%${opts.q}%`);
    where.push(`(c.email ilike $${params.length} or c.first_name ilike $${params.length} or c.last_name ilike $${params.length} or (c.first_name || ' ' || c.last_name) ilike $${params.length})`);
  }
  if (opts.tag) {
    params.push(opts.tag);
    where.push(`exists (select 1 from contact_tags ct join tags t on t.id = ct.tag_id where ct.contact_id = c.id and t.name = $${params.length})`);
  }
  params.push(opts.limit ?? 200);
  return d.query<ContactRow>(
    `select c.id, c.email, c.first_name, c.last_name, c.phone, c.source, c.lifecycle, c.email_status, c.created_at,
            coalesce(array_agg(t.name order by t.name) filter (where t.name is not null), '{}') as tags
       from contacts c
       left join contact_tags ct on ct.contact_id = c.id
       left join tags t on t.id = ct.tag_id
      ${where.length ? "where " + where.join(" and ") : ""}
      group by c.id
      order by c.created_at desc
      limit $${params.length}`,
    params,
  );
}

export async function countContacts() {
  const d = await db();
  const [r] = await d.query<{ n: number }>("select count(*)::int as n from contacts");
  return r.n;
}

export async function getContact(id: number) {
  const d = await db();
  const [contact] = await d.query<ContactRow & { custom: Record<string, string>; utm: Record<string, string> }>(
    `select c.*, coalesce(array_agg(t.name order by t.name) filter (where t.name is not null), '{}') as tags
       from contacts c
       left join contact_tags ct on ct.contact_id = c.id
       left join tags t on t.id = ct.tag_id
      where c.id = $1 group by c.id`,
    [id],
  );
  if (!contact) return null;
  const events = await d.query<{ id: number; type: string; payload: Record<string, unknown>; occurred_at: string }>(
    "select id, type, payload, occurred_at from events where contact_id = $1 order by occurred_at desc, id desc limit 100",
    [id],
  );
  const deals = await d.query<{ id: number; title: string; value_cents: number; stage: string }>(
    "select d.id, d.title, d.value_cents, s.name as stage from deals d join stages s on s.id = d.stage_id where d.contact_id = $1 order by d.created_at desc",
    [id],
  );
  return { contact, events, deals };
}

export async function listTags() {
  const d = await db();
  return d.query<{ name: string; n: number }>(
    "select t.name, count(ct.contact_id)::int as n from tags t left join contact_tags ct on ct.tag_id = t.id group by t.id order by t.name",
  );
}

export type Stage = { id: number; name: string; position: number; is_won: boolean };
export type DealCard = {
  id: number;
  title: string;
  value_cents: number;
  stage_id: number;
  contact_id: number;
  contact_name: string;
  email: string;
  /** Whole days since the deal entered its current stage (only stage moves touch updated_at). */
  days_in_stage: number;
};

export async function getPipeline() {
  const d = await db();
  const stages = await d.query<Stage>("select * from stages order by position");
  const deals = await d.query<DealCard>(
    `select d.id, d.title, d.value_cents, d.stage_id, d.contact_id, trim(c.first_name || ' ' || c.last_name) as contact_name, c.email,
            floor(extract(epoch from now() - d.updated_at) / 86400)::int as days_in_stage
       from deals d join contacts c on c.id = d.contact_id order by d.updated_at desc`,
  );
  return { stages, deals };
}

export async function listStages() {
  const d = await db();
  return d.query<Stage>("select * from stages order by position");
}

export type Funnel = {
  id: number;
  slug: string;
  name: string;
  headline: string;
  subheadline: string;
  bullets: string;
  cta_label: string;
  tag: string;
  thank_you: string;
  booking_url: string;
  views: number;
};

export async function getFunnel(slug: string) {
  const d = await publicDb();
  const [f] = await d.query<Funnel>("select * from funnels where slug = $1", [slug]);
  return f ?? null;
}

/** Loads a public funnel page and counts the view. */
export async function viewFunnel(slug: string) {
  const d = await publicDb();
  const [f] = await d.query<Funnel>("update funnels set views = views + 1 where slug = $1 returning *", [slug]);
  return f ?? null;
}

export async function listFunnels() {
  const d = await db();
  return d.query<Funnel & { submissions: number }>(
    `select f.*, (select count(*)::int from events e where e.type = 'form.submitted' and e.payload->>'funnel' = f.slug) as submissions
       from funnels f order by f.created_at`,
  );
}

// ---------- Email ----------

export async function getEmailOverview() {
  const d = await db();
  const [stats] = await d.query<{ sent: number; opened: number; clicked: number; unsubs: number; queued: number }>(
    `select
       (select count(*)::int from email_sends where status = 'sent' and sent_at >= now() - interval '30 days') as sent,
       (select count(*)::int from email_sends where status = 'sent' and sent_at >= now() - interval '30 days' and opened_at is not null) as opened,
       (select count(*)::int from email_sends where status = 'sent' and sent_at >= now() - interval '30 days' and clicked_at is not null) as clicked,
       (select count(*)::int from events where type = 'email.unsubscribed' and occurred_at >= now() - interval '30 days') as unsubs,
       (select count(*)::int from email_sends where status in ('queued','sending')) as queued`,
  );
  const broadcasts = await d.query<{
    id: number; subject: string; segment_tag: string | null; status: string; recipients: number;
    created_at: string; sent: number; opened: number; clicked: number;
  }>(
    `select b.*,
            count(s.id) filter (where s.status = 'sent')::int as sent,
            count(s.opened_at)::int as opened,
            count(s.clicked_at)::int as clicked
       from broadcasts b left join email_sends s on s.broadcast_id = b.id
      group by b.id order by b.created_at desc limit 50`,
  );
  const settingsRows = await d.query<{ key: string; value: string }>(
    "select key, value from settings where key in ('business_name','address','notify_email')",
  );
  const settings = Object.fromEntries(settingsRows.map((r) => [r.key, r.value])) as { business_name: string; address: string; notify_email: string };
  return { stats, broadcasts, settings };
}

export async function getAudiences() {
  const d = await db();
  const [all] = await d.query<{ n: number }>("select count(*)::int as n from contacts where email_status = 'subscribed'");
  const tags = await d.query<{ name: string; n: number }>(
    `select t.name, count(c.id)::int as n from tags t
       join contact_tags ct on ct.tag_id = t.id
       join contacts c on c.id = ct.contact_id and c.email_status = 'subscribed'
      group by t.id order by t.name`,
  );
  return { all: all.n, tags };
}

export async function getBroadcast(id: number) {
  const d = await db();
  const [b] = await d.query<{ id: number; subject: string; body: string; segment_tag: string | null; status: string; recipients: number; created_at: string }>(
    "select * from broadcasts where id = $1",
    [id],
  );
  if (!b) return null;
  const sends = await d.query<{
    id: number; contact_id: number; name: string; email: string; status: string;
    sent_at: string | null; opened_at: string | null; clicked_at: string | null; error: string | null;
  }>(
    `select s.id, s.contact_id, trim(c.first_name || ' ' || c.last_name) as name, c.email, s.status, s.sent_at, s.opened_at, s.clicked_at, s.error
       from email_sends s join contacts c on c.id = s.contact_id where s.broadcast_id = $1 order by s.id`,
    [id],
  );
  return { broadcast: b, sends };
}

export async function getSend(id: number) {
  const d = await db();
  const [s] = await d.query<{
    id: number; contact_id: number; name: string; email: string; subject: string; html: string | null; status: string;
    provider: string | null; error: string | null; sent_at: string | null; opened_at: string | null; clicked_at: string | null;
    broadcast_id: number | null; sequence_id: number | null; sequence_name: string | null;
  }>(
    `select s.*, trim(c.first_name || ' ' || c.last_name) as name, c.email, st.sequence_id, sq.name as sequence_name
       from email_sends s join contacts c on c.id = s.contact_id
       left join sequence_steps st on st.id = s.step_id left join sequences sq on sq.id = st.sequence_id
      where s.id = $1`,
    [id],
  );
  return s ?? null;
}

export async function listSequences() {
  const d = await db();
  return d.query<{
    id: number; name: string; trigger_tag: string; active: boolean; steps: number;
    active_n: number; completed_n: number; sent: number; opened: number;
  }>(
    `select s.id, s.name, s.trigger_tag, s.active,
            (select count(*)::int from sequence_steps st where st.sequence_id = s.id) as steps,
            (select count(*)::int from enrollments e where e.sequence_id = s.id and e.status = 'active') as active_n,
            (select count(*)::int from enrollments e where e.sequence_id = s.id and e.status = 'completed') as completed_n,
            (select count(*)::int from email_sends es join sequence_steps st on st.id = es.step_id where st.sequence_id = s.id and es.status = 'sent') as sent,
            (select count(*)::int from email_sends es join sequence_steps st on st.id = es.step_id where st.sequence_id = s.id and es.opened_at is not null) as opened
       from sequences s order by s.created_at`,
  );
}

export async function getSequence(id: number) {
  const d = await db();
  const [seq] = await d.query<{ id: number; name: string; trigger_tag: string; active: boolean }>("select * from sequences where id = $1", [id]);
  if (!seq) return null;
  const steps = await d.query<{ id: number; position: number; delay_hours: number; subject: string; body: string; sent: number; opened: number; clicked: number }>(
    `select st.id, st.position, st.delay_hours, st.subject, st.body,
            count(es.id) filter (where es.status = 'sent')::int as sent,
            count(es.opened_at)::int as opened, count(es.clicked_at)::int as clicked
       from sequence_steps st left join email_sends es on es.step_id = st.id
      where st.sequence_id = $1 group by st.id order by st.position`,
    [id],
  );
  const enrollments = await d.query<{ id: number; contact_id: number; name: string; email: string; step_index: number; status: string; next_run_at: string | null; created_at: string }>(
    `select e.id, e.contact_id, trim(c.first_name || ' ' || c.last_name) as name, c.email, e.step_index, e.status, e.next_run_at, e.created_at
       from enrollments e join contacts c on c.id = e.contact_id where e.sequence_id = $1 order by e.created_at desc limit 100`,
    [id],
  );
  const [tagged] = await d.query<{ n: number }>(
    `select count(*)::int as n from contacts c join contact_tags ct on ct.contact_id = c.id join tags t on t.id = ct.tag_id
      where t.name = $1 and c.email_status = 'subscribed'
        and not exists (select 1 from enrollments e where e.sequence_id = $2 and e.contact_id = c.id)`,
    [seq.trigger_tag, id],
  );
  return { seq, steps, enrollments, notEnrolled: tagged.n };
}

// ---------- Automations ----------

export type AutomationListItem = {
  id: number; name: string; active: boolean; trigger: Trigger; actions: Action[];
  runs: number; waiting: number; failed: number; last_run: string | null;
};

export async function listAutomations() {
  const d = await db();
  // Count each contact's trip once (not the child runs a Wait branch spawns),
  // and leave out runs that stopped at an If before doing anything.
  return d.query<AutomationListItem>(
    `select a.id, a.name, a.active, a.trigger, a.actions,
            count(r.id) filter (where r.status <> 'skipped')::int as runs,
            count(r.id) filter (where r.status = 'waiting')::int as waiting,
            count(r.id) filter (where r.status = 'failed')::int as failed,
            max(r.created_at) filter (where r.status <> 'skipped') as last_run
       from automations a left join automation_runs r on r.automation_id = a.id and r.parent_run_id is null
      group by a.id order by a.created_at`,
  );
}

export type RunLog = { node?: string; kind?: string; step?: number; action: string; ok: boolean; note: string; at: string };
export type FlowRun = { id: number; contact_id: number; name: string; email: string; status: string; next_run_at: string | null; log: RunLog[]; error: string | null; created_at: string };
/** Per step, last 30 days: how many contacts reached it (and for an If, how many went each way). */
export type NodeStats = Record<string, { n: number; yes: number; no: number; failed: number }>;

export async function getAutomation(id: number) {
  const d = await db();
  const [auto] = await d.query<{ id: number; name: string; active: boolean; run_once: boolean; graph: Flow | null; trigger: Trigger; conditions: Condition[]; actions: Action[] }>(
    "select id, name, active, run_once, graph, trigger, conditions, actions from automations where id = $1",
    [id],
  );
  if (!auto) return null;
  // A Wait on one branch continues as a child run; fold its steps into the contact's trip.
  const runs = await d.query<FlowRun>(
    `select r.id, r.contact_id, trim(c.first_name || ' ' || c.last_name) as name, c.email,
            case when exists (select 1 from automation_runs ch where ch.parent_run_id = r.id and ch.status = 'waiting') and r.status = 'completed'
                 then 'waiting' else r.status end as status,
            coalesce(r.next_run_at, (select min(ch.next_run_at) from automation_runs ch where ch.parent_run_id = r.id)) as next_run_at,
            r.log || coalesce((select jsonb_agg(e order by ch.id) from automation_runs ch, jsonb_array_elements(ch.log) e where ch.parent_run_id = r.id), '[]'::jsonb) as log,
            r.error, r.created_at
       from automation_runs r join contacts c on c.id = r.contact_id
      where r.automation_id = $1 and r.parent_run_id is null
      order by r.created_at desc, r.id desc limit 40`,
    [id],
  );
  const statRows = await d.query<{ node: string; n: number; yes: number; no: number; failed: number }>(
    `select coalesce(e->>'node', 'a' || (e->>'step')) as node, count(*)::int as n,
            count(*) filter (where e->>'note' = 'yes')::int as yes,
            count(*) filter (where e->>'note' = 'no')::int as no,
            count(*) filter (where e->>'ok' = 'false')::int as failed
       from automation_runs r, jsonb_array_elements(r.log) e
      where r.automation_id = $1 and r.created_at > now() - interval '30 days'
      group by 1`,
    [id],
  );
  const stats: NodeStats = Object.fromEntries(statRows.map(({ node, ...s }) => [node, s]));
  const [tags, stages, sequences, funnels] = await Promise.all([
    d.query<{ name: string }>("select name from tags order by name"),
    d.query<{ name: string }>("select name from stages order by position"),
    d.query<{ id: number; name: string }>("select id, name from sequences order by name"),
    d.query<{ slug: string; name: string }>("select slug, name from funnels order by name"),
  ]);
  return {
    auto,
    flow: auto.graph ?? linearToFlow(auto.trigger, auto.conditions, auto.actions),
    runs,
    stats,
    options: { tags: tags.map((t) => t.name), stages: stages.map((s) => s.name), sequences, funnels },
  };
}

export async function getDashboard() {
  const d = await db();
  const [kpi] = await d.query<{
    leads_7: number;
    leads_prev_7: number;
    leads_30: number;
    calls_30: number;
    clients_30: number;
    revenue_mtd_cents: number;
    total: number;
  }>(
    `select
       (select count(*)::int from contacts where created_at >= now() - interval '7 days') as leads_7,
       (select count(*)::int from contacts where created_at >= now() - interval '14 days' and created_at < now() - interval '7 days') as leads_prev_7,
       (select count(*)::int from contacts where created_at >= now() - interval '30 days') as leads_30,
       (select count(*)::int from events where type = 'call.booked' and occurred_at >= now() - interval '30 days') as calls_30,
       (select count(*)::int from events where type = 'payment.received' and occurred_at >= now() - interval '30 days') as clients_30,
       (select coalesce(sum((payload->>'amount_cents')::int), 0)::int from events
          where type = 'payment.received' and occurred_at >= date_trunc('month', now())) as revenue_mtd_cents,
       (select count(*)::int from contacts) as total`,
  );
  const daily = await d.query<{ day: string; leads: number }>(
    `select to_char(g.day, 'YYYY-MM-DD') as day, count(c.id)::int as leads
       from generate_series(date_trunc('day', now()) - interval '29 days', date_trunc('day', now()), interval '1 day') as g(day)
       left join contacts c on date_trunc('day', c.created_at) = g.day
      group by g.day order by g.day`,
  );
  const bySource = await d.query<{ source: string; n: number }>(
    "select source, count(*)::int as n from contacts where created_at >= now() - interval '30 days' group by source order by n desc",
  );
  const pipeline = await d.query<{ name: string; deals: number; value_cents: number }>(
    `select s.name, count(d.id)::int as deals, coalesce(sum(d.value_cents), 0)::int as value_cents
       from stages s left join deals d on d.stage_id = s.id group by s.id order by s.position`,
  );
  const recent = await d.query<{ id: number; type: string; occurred_at: string; contact_id: number; name: string }>(
    `select e.id, e.type, e.occurred_at, c.id as contact_id, trim(c.first_name || ' ' || c.last_name) as name
       from events e join contacts c on c.id = e.contact_id order by e.occurred_at desc, e.id desc limit 8`,
  );
  const funnels = await d.query<{ slug: string; name: string; views: number; submissions: number }>(
    `select f.slug, f.name, f.views,
            (select count(*)::int from events e where e.type = 'form.submitted' and e.payload->>'funnel' = f.slug) as submissions
       from funnels f`,
  );
  return { kpi, daily, bySource, pipeline, recent, funnels };
}
