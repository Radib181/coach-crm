"use server";

import Papa from "papaparse";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "./db";
import { addTag, logEvent, moveContactToStage, removeTag, upsertContact } from "./contacts";
import { automationSchema, flowActions } from "./automation-types";
import { sendEmail } from "./email";
import {
  createBroadcast,
  enrollForTag,
  getSettings,
  processEmailQueue,
  renderForContact,
  segmentSize,
  unsubscribeContact,
  verifyUnsubscribeToken,
} from "./email-engine";

// NOTE: v1 runs single-user on your machine with no login. Before deploying,
// switch on the ready-made login in src/lib/auth.ts: call requireUser() at the
// top of every action below except submitFunnelAction and unsubscribeAction,
// which are public by design.

export type FormState = { ok?: boolean; error?: string; message?: string };

const refresh = () => revalidatePath("/", "layout");
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

const contactSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  first_name: z.string().max(100).optional(),
  last_name: z.string().max(100).optional(),
  phone: z.string().max(40).optional(),
});

export async function createContactAction(_: FormState, fd: FormData): Promise<FormState> {
  const parsed = contactSchema.safeParse({
    email: str(fd, "email"),
    first_name: str(fd, "first_name"),
    last_name: str(fd, "last_name"),
    phone: str(fd, "phone"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const db = await getDb();
  const { id, created } = await upsertContact(db, { ...parsed.data, source: "manual" });
  for (const t of str(fd, "tags").split(",")) if (t.trim()) await addTag(db, id, t);
  refresh();
  return { ok: true, message: created ? "Contact added" : "Contact already existed — updated" };
}

export async function updateContactAction(id: number, _: FormState, fd: FormData): Promise<FormState> {
  const parsed = contactSchema.safeParse({
    email: str(fd, "email"),
    first_name: str(fd, "first_name"),
    last_name: str(fd, "last_name"),
    phone: str(fd, "phone"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const lifecycle = z.enum(["lead", "client", "alumni"]).catch("lead").parse(str(fd, "lifecycle"));
  const db = await getDb();
  try {
    await db.query(
      "update contacts set email=$2, first_name=$3, last_name=$4, phone=$5, lifecycle=$6, updated_at=now() where id=$1",
      [id, parsed.data.email, parsed.data.first_name ?? "", parsed.data.last_name ?? "", parsed.data.phone ?? "", lifecycle],
    );
  } catch {
    return { error: "Another contact already uses that email" };
  }
  refresh();
  return { ok: true, message: "Saved" };
}

export async function deleteContactAction(id: number) {
  const db = await getDb();
  await db.query("delete from contacts where id = $1", [id]);
  refresh();
  redirect("/contacts");
}

export async function addTagAction(id: number, fd: FormData) {
  const db = await getDb();
  for (const t of str(fd, "tag").split(",")) await addTag(db, id, t);
  refresh();
}

export async function removeTagAction(id: number, tag: string) {
  const db = await getDb();
  await removeTag(db, id, tag);
  refresh();
}

export async function addNoteAction(id: number, fd: FormData) {
  const note = str(fd, "note");
  if (!note) return;
  const db = await getDb();
  await logEvent(db, id, "note.added", { text: note.slice(0, 5000) });
  refresh();
}

export async function setEmailStatusAction(id: number, status: "subscribed" | "unsubscribed") {
  const db = await getDb();
  if (status === "unsubscribed") {
    await unsubscribeContact(db, id, "manual");
  } else {
    await db.query("update contacts set email_status = 'subscribed', updated_at = now() where id = $1", [id]);
    await logEvent(db, id, "email.resubscribed");
  }
  refresh();
}

/** CSV import. Recognises common header names; dedupes by email. */
export async function importCsvAction(_: FormState, fd: FormData): Promise<FormState> {
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file" };
  if (file.size > 5_000_000) return { error: "File is over 5 MB — split it and import in parts" };
  const tag = str(fd, "tag");
  const parsed = Papa.parse<Record<string, string>>(await file.text(), {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim().toLowerCase().replace(/[\s-]+/g, "_"),
  });
  const pickField = (row: Record<string, string>, keys: string[]) => keys.map((k) => row[k]).find((v) => v?.trim())?.trim() ?? "";
  const db = await getDb();
  let created = 0, updated = 0, skipped = 0;
  for (const row of parsed.data) {
    let first = pickField(row, ["first_name", "firstname", "first", "given_name"]);
    let last = pickField(row, ["last_name", "lastname", "last", "surname", "family_name"]);
    const full = pickField(row, ["name", "full_name"]);
    if (!first && !last && full) [first, last = ""] = [full.split(" ")[0], full.split(" ").slice(1).join(" ")];
    const email = pickField(row, ["email", "email_address", "e_mail"]);
    if (!z.string().email().safeParse(email).success) { skipped++; continue; }
    const res = await upsertContact(db, { email, first_name: first, last_name: last, phone: pickField(row, ["phone", "phone_number", "mobile"]), source: "import" });
    if (res.created) created++; else updated++;
    if (tag) await addTag(db, res.id, tag);
  }
  refresh();
  return { ok: true, message: `Imported ${created} new, updated ${updated}, skipped ${skipped} without a valid email` };
}

export async function moveDealAction(dealId: number, stageId: number) {
  const db = await getDb();
  const [deal] = await db.query<{ contact_id: number }>("select contact_id from deals where id = $1", [dealId]);
  if (!deal) return;
  await moveContactToStage(db, deal.contact_id, { dealId, stageId });
  refresh();
}

export async function createDealAction(contactId: number, fd: FormData) {
  const title = str(fd, "title") || "Coaching";
  const value = Math.max(0, Math.round(Number(str(fd, "value") || 0) * 100)) || 0;
  const db = await getDb();
  const [stage] = await db.query<{ id: number; name: string }>("select id, name from stages order by position limit 1");
  await db.query("insert into deals (contact_id, stage_id, title, value_cents) values ($1,$2,$3,$4)", [contactId, stage.id, title, value]);
  await logEvent(db, contactId, "deal.created", { title, stage: stage.name });
  refresh();
}

const funnelSchema = z.object({
  name: z.string().min(1).max(120),
  headline: z.string().min(1).max(200),
  subheadline: z.string().max(500),
  bullets: z.string().max(2000),
  cta_label: z.string().min(1).max(60),
  tag: z.string().min(1).max(60),
  thank_you: z.string().max(500),
  booking_url: z.union([z.literal(""), z.string().url("Booking link must be a full URL (https://…)")]),
});

export async function updateFunnelAction(slug: string, _: FormState, fd: FormData): Promise<FormState> {
  const parsed = funnelSchema.safeParse(Object.fromEntries(Object.keys(funnelSchema.shape).map((k) => [k, str(fd, k)])));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const f = parsed.data;
  const db = await getDb();
  await db.query(
    `update funnels set name=$2, headline=$3, subheadline=$4, bullets=$5, cta_label=$6, tag=$7, thank_you=$8, booking_url=$9 where slug=$1`,
    [slug, f.name, f.headline, f.subheadline, f.bullets, f.cta_label, f.tag.toLowerCase().replace(/\s+/g, "-"), f.thank_you, f.booking_url],
  );
  refresh();
  return { ok: true, message: "Funnel saved" };
}

/**
 * Public opt-in from a funnel page. Runs the built-in "new opt-in" automation:
 * create/update contact → tag → open a Lead deal → send welcome email.
 */
export async function submitFunnelAction(slug: string, _: FormState, fd: FormData): Promise<FormState> {
  if (str(fd, "company_website")) return { ok: true }; // honeypot: bots fill hidden fields
  const parsed = z
    .object({ email: z.string().trim().toLowerCase().email("Please enter a valid email"), first_name: z.string().trim().max(100) })
    .safeParse({ email: str(fd, "email"), first_name: str(fd, "first_name") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (fd.get("consent") !== "on") return { error: "Please tick the box so we can email you" };

  const db = await getDb();
  const [funnel] = await db.query<{ name: string; tag: string; booking_url: string }>(
    "select name, tag, booking_url from funnels where slug = $1",
    [slug],
  );
  if (!funnel) return { error: "This page is no longer available" };

  const utm = Object.fromEntries(
    ["utm_source", "utm_medium", "utm_campaign"].map((k) => [k, str(fd, k)]).filter(([, v]) => v),
  );
  const { id, created } = await upsertContact(db, { ...parsed.data, source: "funnel", consent: true, utm });
  await db.query("update contacts set email_status = 'subscribed', consent_at = coalesce(consent_at, now()) where id = $1", [id]);
  await logEvent(db, id, "form.submitted", { funnel: slug, ...utm });
  await addTag(db, id, funnel.tag);

  if (created) {
    const [stage] = await db.query<{ id: number; name: string }>("select id, name from stages order by position limit 1");
    await db.query("insert into deals (contact_id, stage_id, title, value_cents) values ($1,$2,$3,0)", [id, stage.id, funnel.name]);
    await logEvent(db, id, "deal.created", { title: funnel.name, stage: stage.name, by: "automation" });
  }

  // The tag above enrolled them in any sequence it triggers (e.g. the welcome
  // series). Run the queue now so the first email goes out within seconds.
  await processEmailQueue(db);

  refresh();
  return { ok: true };
}

// ---------- Email: settings, broadcasts, sequences ----------

export async function saveEmailSettingsAction(_: FormState, fd: FormData): Promise<FormState> {
  const business = str(fd, "business_name").slice(0, 120);
  const address = str(fd, "address").slice(0, 300);
  const notify = str(fd, "notify_email").toLowerCase();
  if (!business) return { error: "Business name is required" };
  if (notify && !z.string().email().safeParse(notify).success) return { error: "Notification email isn't a valid address" };
  const db = await getDb();
  await db.query("update settings set value = $1 where key = 'business_name'", [business]);
  await db.query("update settings set value = $1 where key = 'address'", [address]);
  await db.query("update settings set value = $1 where key = 'notify_email'", [notify]);
  refresh();
  return { ok: true, message: "Saved" };
}

const emailSchema = z.object({
  subject: z.string().trim().min(1, "Add a subject").max(200),
  body: z.string().trim().min(1, "Write the email body").max(20000),
});

export async function sendTestEmailAction(fd: FormData): Promise<FormState> {
  const parsed = emailSchema.safeParse({ subject: str(fd, "subject"), body: str(fd, "body") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const to = z.string().trim().toLowerCase().email().safeParse(str(fd, "test_to"));
  if (!to.success) return { error: "Enter a valid test address" };
  const db = await getDb();
  const settings = await getSettings(db);
  const sample = { id: 0, email: to.data, first_name: "Alex", last_name: "Sample", email_status: "subscribed" };
  const msg = renderForContact(settings, null, sample, `[TEST] ${parsed.data.subject}`, parsed.data.body);
  const res = await sendEmail({ to: to.data, ...msg });
  return res.ok
    ? { ok: true, message: res.provider === "dev" ? "Test logged to the server console (no Resend key set)" : `Test sent to ${to.data}` }
    : { error: `Send failed: ${res.error}` };
}

export async function sendBroadcastAction(fd: FormData): Promise<FormState> {
  const parsed = emailSchema.safeParse({ subject: str(fd, "subject"), body: str(fd, "body") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const tag = str(fd, "segment") || null;
  const db = await getDb();
  if ((await segmentSize(db, tag)) === 0) return { error: "Nobody subscribed matches that audience" };
  const { id } = await createBroadcast(db, { ...parsed.data, tag });
  await processEmailQueue(db);
  refresh();
  redirect(`/email/${id}`);
}

export async function createSequenceAction(fd: FormData) {
  const name = str(fd, "name").slice(0, 120) || "New sequence";
  const tag = str(fd, "trigger_tag").toLowerCase().replace(/\s+/g, "-").slice(0, 60);
  if (!tag) return;
  const db = await getDb();
  const [s] = await db.query<{ id: number }>("insert into sequences (name, trigger_tag) values ($1,$2) returning id", [name, tag]);
  await db.query(
    "insert into sequence_steps (sequence_id, position, delay_hours, subject, body) values ($1, 0, 0, 'Welcome!', $2)",
    [s.id, "Hi {{first_name}},\n\nThanks for joining. Here's what to expect next…"],
  );
  refresh();
  redirect(`/sequences/${s.id}`);
}

export async function updateSequenceAction(id: number, _: FormState, fd: FormData): Promise<FormState> {
  const name = str(fd, "name").slice(0, 120);
  const tag = str(fd, "trigger_tag").toLowerCase().replace(/\s+/g, "-").slice(0, 60);
  if (!name || !tag) return { error: "Name and trigger tag are required" };
  const db = await getDb();
  await db.query("update sequences set name = $2, trigger_tag = $3, active = $4 where id = $1", [id, name, tag, fd.get("active") === "on"]);
  refresh();
  return { ok: true, message: "Saved" };
}

export async function deleteSequenceAction(id: number) {
  const db = await getDb();
  await db.query("delete from sequences where id = $1", [id]);
  refresh();
  redirect("/sequences");
}

const stepSchema = z.object({
  wait: z.coerce.number().min(0).max(365 * 24),
  unit: z.enum(["hours", "days"]),
  subject: z.string().trim().min(1, "Add a subject").max(200),
  body: z.string().trim().min(1, "Write the email body").max(20000),
});

export async function saveStepAction(sequenceId: number, stepId: number | null, _: FormState, fd: FormData): Promise<FormState> {
  const parsed = stepSchema.safeParse({ wait: str(fd, "wait") || 0, unit: str(fd, "unit"), subject: str(fd, "subject"), body: str(fd, "body") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const hours = parsed.data.unit === "days" ? parsed.data.wait * 24 : parsed.data.wait;
  const db = await getDb();
  if (stepId) {
    await db.query("update sequence_steps set delay_hours = $3, subject = $4, body = $5 where id = $1 and sequence_id = $2", [
      stepId, sequenceId, hours, parsed.data.subject, parsed.data.body,
    ]);
  } else {
    await db.query(
      `insert into sequence_steps (sequence_id, position, delay_hours, subject, body)
       values ($1, coalesce((select max(position) + 1 from sequence_steps where sequence_id = $1), 0), $2, $3, $4)`,
      [sequenceId, hours, parsed.data.subject, parsed.data.body],
    );
  }
  refresh();
  return { ok: true, message: stepId ? "Step saved" : "Step added" };
}

export async function deleteStepAction(sequenceId: number, stepId: number) {
  const db = await getDb();
  await db.query("delete from sequence_steps where id = $1 and sequence_id = $2", [stepId, sequenceId]);
  // Re-number so enrollments' step_index keeps pointing at the right email.
  await db.query(
    `update sequence_steps s set position = r.pos - 1
       from (select id, row_number() over (order by position) as pos from sequence_steps where sequence_id = $1) r
      where s.id = r.id`,
    [sequenceId],
  );
  refresh();
}

/** Enroll contacts who already had the trigger tag before the sequence existed. */
export async function enrollExistingAction(sequenceId: number) {
  const db = await getDb();
  const [s] = await db.query<{ trigger_tag: string }>("select trigger_tag from sequences where id = $1", [sequenceId]);
  if (!s) return;
  const ids = await db.query<{ id: number }>(
    `select c.id from contacts c join contact_tags ct on ct.contact_id = c.id join tags t on t.id = ct.tag_id
      where t.name = $1 and c.email_status = 'subscribed'`,
    [s.trigger_tag],
  );
  for (const { id } of ids) await enrollForTag(db, id, s.trigger_tag);
  await processEmailQueue(db);
  refresh();
}

// ---------- Automations ----------

export async function createAutomationAction() {
  // Starts as a valid two-step flow (opt-in → notify me) that's switched off.
  const trigger = { type: "form_submitted", funnel: "" };
  const action = { type: "notify", message: "{{first_name}} just opted in." };
  const flow = {
    nodes: [
      { id: "t", kind: "trigger", x: 0, y: 0, data: trigger },
      { id: "n1", kind: "action", x: 320, y: 0, data: action },
    ],
    edges: [{ id: "e-t-n1", source: "t", handle: "out", target: "n1" }],
  };
  const db = await getDb();
  const [a] = await db.query<{ id: number }>(
    `insert into automations (name, active, trigger, actions, graph)
     values ('Untitled automation', false, $1, $2, $3) returning id`,
    [JSON.stringify(trigger), JSON.stringify([action]), JSON.stringify(flow)],
  );
  refresh();
  redirect(`/automations/${a.id}`);
}

export type FlowSaveState = FormState & { nodeId?: string };

/** The canvas posts the whole flow as JSON; validate every step and connection before saving. */
export async function saveAutomationAction(id: number, _: FlowSaveState, fd: FormData): Promise<FlowSaveState> {
  let raw: { flow?: { nodes?: { id?: string }[] } } | undefined;
  try {
    raw = JSON.parse(str(fd, "config"));
  } catch {
    return { error: "Couldn't read the flow — reload and try again" };
  }
  const parsed = automationSchema.safeParse(raw);
  if (!parsed.success) {
    // Point the canvas at the step that needs fixing.
    const issue = parsed.error.issues[0];
    const [, where, which] = issue.path;
    const nodeId = where === "node" ? String(which) : where === "nodes" ? raw?.flow?.nodes?.[Number(which)]?.id : undefined;
    return { error: issue.message, nodeId };
  }
  const a = parsed.data;
  const trigger = a.flow.nodes.find((n) => n.kind === "trigger")!.data;
  const db = await getDb();
  await db.query(
    "update automations set name=$2, active=$3, run_once=$4, trigger=$5, conditions='[]', actions=$6, graph=$7, updated_at=now() where id=$1",
    [id, a.name, a.active, a.run_once, JSON.stringify(trigger), JSON.stringify(flowActions(a.flow)), JSON.stringify(a.flow)],
  );
  refresh();
  return { ok: true, message: a.active ? "Saved — it's live" : "Saved (off)" };
}

export async function toggleAutomationAction(id: number, active: boolean) {
  const db = await getDb();
  await db.query("update automations set active = $2, updated_at = now() where id = $1", [id, active]);
  refresh();
}

export async function deleteAutomationAction(id: number) {
  const db = await getDb();
  await db.query("delete from automations where id = $1", [id]);
  refresh();
  redirect("/automations");
}

/** Public: confirm unsubscribe from the link in an email footer. */
export async function unsubscribeAction(token: string): Promise<FormState> {
  const db = await getDb();
  const id = verifyUnsubscribeToken((await getSettings(db)).secret, token);
  if (!id) return { error: "This unsubscribe link isn't valid." };
  await unsubscribeContact(db, id, "link");
  return { ok: true };
}
