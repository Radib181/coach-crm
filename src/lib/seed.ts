import { randomBytes } from "node:crypto";
import type { Db } from "./db";

/**
 * Runs on every start: a signing secret for unsubscribe/click links, sender
 * settings, and a starter welcome sequence (only if there are no sequences yet).
 */
export async function ensureDefaults(db: Db) {
  await db.query("insert into settings (key, value) values ('secret', $1) on conflict do nothing", [randomBytes(32).toString("hex")]);
  await db.query(
    "insert into settings (key, value) values ('business_name', 'My Coaching'), ('address', ''), ('notify_email', '') on conflict do nothing",
  );
  // Pipeline stages are required (funnel sign-ups open a deal in the first one).
  for (const [i, s] of DEFAULT_STAGES.entries()) {
    await db.query("insert into stages (name, position, is_won) values ($1,$2,$3) on conflict do nothing", [s.name, i, s.won]);
  }
  await ensureStarterAutomations(db);
  const [{ n }] = await db.query<{ n: number }>("select count(*)::int as n from sequences");
  if (n > 0) return;
  const [seq] = await db.query<{ id: number }>(
    "insert into sequences (name, trigger_tag) values ('Lead magnet welcome', 'lead-magnet') returning id",
  );
  const steps = [
    {
      delay: 0,
      subject: "Your Career Clarity Guide is here",
      body: "Hi {{first_name}},\n\nThanks for grabbing the **Career Clarity Guide**. Set aside 30 minutes this week, work through step 1, and write down what surprised you.\n\nOver the next few days I'll send two short emails to help you put it into practice.\n\nTalk soon",
    },
    {
      delay: 48,
      subject: "The #1 mistake people make when changing careers",
      body: "Hi {{first_name}},\n\nMost people start by browsing job listings. That's backwards: you end up choosing from what's in front of you instead of what fits you.\n\nStart with step 2 of the guide instead: list the moments in the last year when you lost track of time. Those are your clues.\n\nReply and tell me one — I read every reply.",
    },
    {
      delay: 72,
      subject: "Want a hand with your plan?",
      body: "Hi {{first_name}},\n\nIf you've worked through the guide and want a second pair of eyes on your plan, I have a few free 20-minute discovery calls open this week.\n\nJust reply to this email and I'll send you a time.\n\nEither way, I'm cheering you on.",
    },
  ];
  for (const [i, s] of steps.entries()) {
    await db.query("insert into sequence_steps (sequence_id, position, delay_hours, subject, body) values ($1,$2,$3,$4,$5)", [
      seq.id,
      i,
      s.delay,
      s.subject,
      s.body,
    ]);
  }
}

/**
 * Two starter rules, created once. "Hot lead" is on; "New client" starts off
 * so nothing emails real clients until you've read it and switched it on.
 */
async function ensureStarterAutomations(db: Db) {
  const [{ n }] = await db.query<{ n: number }>("select count(*)::int as n from automations");
  if (n > 0) return;
  const rules = [
    {
      name: "Hot lead: clicked an email",
      active: true,
      trigger: { type: "email_clicked" },
      conditions: [{ type: "lifecycle_is", lifecycle: "lead" }],
      actions: [
        { type: "add_tag", tag: "hot-lead" },
        { type: "notify", message: "{{first_name}} just clicked a link in your email. Good moment to reach out." },
      ],
    },
    {
      name: "New client onboarding",
      active: false,
      trigger: { type: "stage_changed", stage: "Client" },
      conditions: [],
      actions: [
        { type: "set_lifecycle", lifecycle: "client" },
        { type: "add_tag", tag: "client" },
        { type: "remove_tag", tag: "hot-lead" },
        {
          type: "send_email",
          subject: "Welcome aboard, {{first_name}}!",
          body: "Hi {{first_name}},\n\nI'm so glad we're working together. Before our first session, take 10 minutes to write down the **one thing** you most want to change in the next 90 days.\n\nSee you soon",
        },
        { type: "wait", hours: 72 },
        { type: "notify", message: "Check in with {{first_name}}: three days since they became a client." },
      ],
    },
  ];
  for (const r of rules) {
    await db.query("insert into automations (name, active, trigger, conditions, actions) values ($1,$2,$3,$4,$5)", [
      r.name,
      r.active,
      JSON.stringify(r.trigger),
      JSON.stringify(r.conditions),
      JSON.stringify(r.actions),
    ]);
  }
}

/**
 * Demo email history so the Email and Sequences pages show real-looking numbers.
 * Runs only when demo data is on, nothing has been sent yet, and only touches
 * the demo contacts (@example.com), so real contacts are never affected.
 */
export async function seedDemoEmails(db: Db) {
  const [{ n }] = await db.query<{ n: number }>("select ((select count(*) from broadcasts) + (select count(*) from email_sends))::int as n");
  if (n > 0) return;
  const [{ demo }] = await db.query<{ demo: number }>("select count(*)::int as demo from contacts where email like '%@example.com'");
  if (demo === 0) return;

  const broadcasts = [
    { subject: "New spots for January coaching", daysAgo: 3, seed: 13, body: "Hi {{first_name}},\n\nI'm opening **3 spots** for 1:1 coaching in January.\n\n[Grab a discovery call](https://cal.com/example/discovery) before they go." },
    { subject: "5 mistakes people make when changing careers", daysAgo: 9, seed: 29, body: "Hi {{first_name}},\n\nMistake #1: browsing job listings before knowing what fits you.\n\n[Read the full list](https://example.com/mistakes)." },
  ];
  for (const b of broadcasts) {
    const [row] = await db.query<{ id: number }>(
      "insert into broadcasts (subject, body, status, created_at, sent_at) values ($1,$2,'sent', now() - make_interval(days => $3::int), now() - make_interval(days => $3::int)) returning id",
      [b.subject, b.body, b.daysAgo],
    );
    await db.query(
      `insert into email_sends (contact_id, broadcast_id, subject, body, html, status, provider, created_at, sent_at, opened_at, clicked_at)
       select c.id, $1::int, $2::text, $3::text, '<p>' || $2::text || '</p>', 'sent', 'demo',
              now() - make_interval(days => $4::int), now() - make_interval(days => $4::int),
              case when (c.id * 7 + $5::int) % 100 < 46 then now() - make_interval(days => $4::int) + interval '2 hours' end,
              case when (c.id * 7 + $5::int) % 100 < 46 and (c.id * 11 + $5::int) % 100 < 28 then now() - make_interval(days => $4::int) + interval '3 hours' end
         from contacts c where c.email_status = 'subscribed' and c.email like '%@example.com'`,
      [row.id, b.subject, b.body, b.daysAgo, b.seed],
    );
    await db.query("update broadcasts set recipients = (select count(*) from email_sends where broadcast_id = $1) where id = $1", [row.id]);
  }

  // First welcome email of the starter sequence, for demo contacts tagged lead-magnet.
  const [step] = await db.query<{ id: number; subject: string; body: string }>(
    "select id, subject, body from sequence_steps order by sequence_id, position limit 1",
  );
  if (step) {
    await db.query(
      `insert into email_sends (contact_id, step_id, subject, body, html, status, provider, created_at, sent_at, opened_at)
       select c.id, $1::int, $2::text, $3::text, '<p>' || $2::text || '</p>', 'sent', 'demo',
              c.created_at, c.created_at,
              case when c.id % 2 = 0 then c.created_at + interval '1 hour' end
         from contacts c
        where c.email_status = 'subscribed' and c.email like '%@example.com'
          and exists (select 1 from contact_tags ct join tags t on t.id = ct.tag_id where ct.contact_id = c.id and t.name = 'lead-magnet')`,
      [step.id, step.subject, step.body],
    );
  }
}

export const DEFAULT_STAGES = [
  { name: "Lead", won: false },
  { name: "Discovery call", won: false },
  { name: "Proposal sent", won: false },
  { name: "Client", won: true },
  { name: "Alumni", won: true },
];

const FIRST = ["Maya", "Jordan", "Priya", "Sam", "Elena", "Omar", "Grace", "Leo", "Aisha", "Noah", "Hana", "Lucas", "Zoe", "Ravi", "Chloe", "Daniel", "Amara", "Ben", "Ines", "Kai"];
const LAST = ["Patel", "Nguyen", "Garcia", "Okafor", "Rossi", "Kim", "Silva", "Cohen", "Mensah", "Lopez", "Fischer", "Ahmed", "Brown", "Tanaka", "Dubois"];
const SOURCES = ["funnel", "funnel", "funnel", "instagram", "referral", "podcast"];
const TAGS = ["lead-magnet", "webinar", "vip", "newsletter", "career-change", "leadership"];

// Small deterministic PRNG so the demo looks the same on every machine.
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

/** Seeds pipeline stages, one funnel and ~60 demo contacts. Skip with SEED_DEMO=false. */
export async function seedDemoData(db: Db) {
  for (const [i, s] of DEFAULT_STAGES.entries()) {
    await db.query("insert into stages (name, position, is_won) values ($1,$2,$3) on conflict do nothing", [s.name, i, s.won]);
  }
  for (const t of TAGS) await db.query("insert into tags (name) values ($1) on conflict do nothing", [t]);

  await db.query(
    `insert into funnels (slug, name, headline, subheadline, bullets, cta_label, tag, thank_you, booking_url)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict do nothing`,
    [
      "clarity",
      "Career Clarity Guide",
      "Find work that actually fits you — in 30 days",
      "Get my free Career Clarity Guide: the 5-step framework I use with every 1:1 coaching client.",
      "Pinpoint the strengths you undervalue\nMap three realistic next-career options\nBuild a 30-day plan you'll actually follow",
      "Send me the free guide",
      "lead-magnet",
      "It's on its way to your inbox. Want to go faster? Book a free 20-minute discovery call.",
      "",
    ],
  );
  await db.query("update funnels set views = 1240 where slug = 'clarity'");

  const stages = await db.query<{ id: number; name: string }>("select id, name from stages order by position");
  const tags = await db.query<{ id: number; name: string }>("select id, name from tags");
  const r = rng(42);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const now = Date.now();

  for (let i = 0; i < 60; i++) {
    const first = pick(FIRST);
    const last = pick(LAST);
    const daysAgo = Math.floor(Math.pow(r(), 1.4) * 45);
    const created = new Date(now - daysAgo * 864e5 - Math.floor(r() * 864e5));
    const source = pick(SOURCES);
    const email = `${first}.${last}${i}@example.com`.toLowerCase();
    const [c] = await db.query<{ id: number }>(
      `insert into contacts (email, first_name, last_name, source, consent_at, created_at, updated_at)
       values ($1,$2,$3,$4,$5,$5,$5) returning id`,
      [email, first, last, source, created.toISOString()],
    );
    await db.query("insert into events (contact_id, type, payload, occurred_at) values ($1,'contact.created',$2,$3)", [
      c.id,
      JSON.stringify({ source }),
      created.toISOString(),
    ]);
    if (source === "funnel") {
      await db.query("insert into events (contact_id, type, payload, occurred_at) values ($1,'form.submitted',$2,$3)", [
        c.id,
        JSON.stringify({ funnel: "clarity" }),
        created.toISOString(),
      ]);
    }
    const tagCount = Math.floor(r() * 3);
    for (let t = 0; t < tagCount; t++) {
      await db.query("insert into contact_tags values ($1,$2) on conflict do nothing", [c.id, pick(tags).id]);
    }
    // Funnel shape: most stay leads, fewer reach later stages.
    const roll = r();
    const stageIdx = roll < 0.45 ? -1 : roll < 0.7 ? 0 : roll < 0.83 ? 1 : roll < 0.91 ? 2 : roll < 0.98 ? 3 : 4;
    if (stageIdx >= 0) {
      const stage = stages[stageIdx];
      const value = [0, 0, 1500, 3000, 3000][stageIdx] || pick([1500, 2500, 3000]);
      const moved = new Date(created.getTime() + r() * (now - created.getTime()));
      await db.query(
        "insert into deals (contact_id, stage_id, title, value_cents, created_at, updated_at) values ($1,$2,$3,$4,$5,$6)",
        [c.id, stage.id, pick(["1:1 Coaching — 3 months", "Group program", "VIP day"]), value * 100, created.toISOString(), moved.toISOString()],
      );
      if (stageIdx >= 1) {
        await db.query("insert into events (contact_id, type, payload, occurred_at) values ($1,'call.booked','{}',$2)", [c.id, moved.toISOString()]);
      }
      if (stage.name === "Client" || stage.name === "Alumni") {
        await db.query("update contacts set lifecycle = 'client' where id = $1", [c.id]);
        await db.query("insert into events (contact_id, type, payload, occurred_at) values ($1,'payment.received',$2,$3)", [
          c.id,
          JSON.stringify({ amount_cents: value * 100 }),
          moved.toISOString(),
        ]);
      }
    }
  }
}

const DEMO_FLOW_NAME = "Funnel opt-in: qualify and follow up";

/**
 * A branching demo flow for the canvas, plus the paths the demo funnel
 * contacts took through it, so its step counts aren't empty on day one.
 * Added once (by name) and only alongside the demo contacts.
 */
export async function seedDemoFlow(db: Db) {
  const [exists] = await db.query("select 1 from automations where name = $1", [DEMO_FLOW_NAME]);
  if (exists) return;
  const contacts = await db.query<{ id: number; created_at: string; tags: string[] }>(
    `select c.id, c.created_at, coalesce(array_agg(t.name) filter (where t.name is not null), '{}') as tags
       from contacts c left join contact_tags ct on ct.contact_id = c.id left join tags t on t.id = ct.tag_id
      where c.email like '%@example.com' and c.source = 'funnel' group by c.id order by c.created_at`,
  );
  if (!contacts.length) return;
  const [seq] = await db.query<{ id: number; name: string }>("select id, name from sequences order by id limit 1");

  const trigger = { type: "form_submitted", funnel: "" };
  const nurture = seq ? { type: "start_sequence", sequence_id: seq.id } : { type: "add_tag", tag: "nurture" };
  const nodes = [
    { id: "t", kind: "trigger", x: 0, y: 140, data: trigger },
    { id: "tag", kind: "action", x: 330, y: 140, data: { type: "add_tag", tag: "new-lead" } },
    { id: "fit", kind: "condition", x: 660, y: 140, data: { type: "has_tag", tag: "career-change" } },
    { id: "nurture", kind: "action", x: 990, y: 0, data: nurture },
    { id: "ping", kind: "action", x: 990, y: 300, data: { type: "notify", message: "{{first_name}} opted in but isn't a career changer — take a look." } },
    { id: "wait", kind: "action", x: 1320, y: 0, data: { type: "wait", hours: 48 } },
    { id: "hot", kind: "condition", x: 1650, y: 0, data: { type: "has_tag", tag: "hot-lead" } },
    { id: "call", kind: "action", x: 1980, y: -120, data: { type: "move_stage", stage: "Discovery call" } },
    { id: "alert", kind: "action", x: 2310, y: -120, data: { type: "notify", message: "{{first_name}} is warm — book a discovery call." } },
    { id: "nudge", kind: "action", x: 1980, y: 160, data: { type: "send_email", subject: "Quick question, {{first_name}}", body: "Hi {{first_name}},\n\nWhat's the one thing holding you back from changing careers this year? Just hit reply — I read every answer." } },
  ];
  const link = (source: string, target: string, handle = "out") => ({ id: `e-${source}-${handle}-${target}`, source, handle, target });
  const edges = [
    link("t", "tag"), link("tag", "fit"), link("fit", "nurture", "yes"), link("fit", "ping", "no"),
    link("nurture", "wait"), link("wait", "hot"), link("hot", "call", "yes"), link("call", "alert"), link("hot", "nudge", "no"),
  ];
  const actions = nodes.filter((n) => n.kind === "action").map((n) => n.data);
  const [auto] = await db.query<{ id: number }>(
    "insert into automations (name, active, run_once, trigger, actions, graph) values ($1, true, true, $2, $3, $4) returning id",
    [DEMO_FLOW_NAME, JSON.stringify(trigger), JSON.stringify(actions), JSON.stringify({ nodes, edges })],
  );

  const now = Date.now();
  for (const c of contacts) {
    const t0 = new Date(c.created_at).getTime();
    const at = (min: number) => new Date(t0 + min * 60_000).toISOString();
    const step = (node: string, kind: string, action: string, note: string, min = 0) => ({ node, kind, action, ok: true, note, at: at(min) });
    const log = [step("t", "trigger", "form_submitted", "started"), step("tag", "action", "add_tag", 'tagged "new-lead"')];
    let status = "completed";
    let cursor: string[] | null = null;
    let nextRun: string | null = null;
    if (!c.tags.includes("career-change")) {
      log.push(step("fit", "condition", "has_tag", "no"), step("ping", "action", "notify", "notified you"));
    } else {
      log.push(step("fit", "condition", "has_tag", "yes"), step("nurture", "action", nurture.type, seq ? `enrolled in ${seq.name}` : 'tagged "nurture"'), step("wait", "action", "wait", "waiting 48h"));
      if (now - t0 < 48 * 3600_000) {
        status = "waiting";
        cursor = ["hot"];
        nextRun = at(48 * 60);
      } else if (c.id % 3 === 0) {
        log.push(step("hot", "condition", "has_tag", "yes", 2880), step("call", "action", "move_stage", "moved to Discovery call", 2880), step("alert", "action", "notify", "notified you", 2880));
      } else {
        log.push(step("hot", "condition", "has_tag", "no", 2880), step("nudge", "action", "send_email", 'queued "Quick question"', 2880));
      }
    }
    await db.query(
      `insert into automation_runs (automation_id, contact_id, status, cursor, next_run_at, log, created_at, updated_at)
       values ($1, $2, $3, $4::jsonb, $5, $6::jsonb, $7, $7)`,
      [auto.id, c.id, status, cursor && JSON.stringify(cursor), nextRun, JSON.stringify(log), c.created_at],
    );
  }
}
