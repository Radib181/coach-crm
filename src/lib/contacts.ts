import "server-only";
import type { Db } from "./db";
import { logEvent } from "./events";
import { enrollForTag } from "./email-engine";

/** Shared write helpers used by server actions and the public funnel form. */

export { logEvent };

/** Adds a tag; a newly added tag enrolls the contact in any sequence it triggers. */
export async function addTag(db: Db, contactId: number, tag: string) {
  const name = tag.trim().toLowerCase().replace(/\s+/g, "-");
  if (!name) return;
  const [t] = await db.query<{ id: number }>(
    "insert into tags (name) values ($1) on conflict (name) do update set name = excluded.name returning id",
    [name],
  );
  const inserted = await db.query("insert into contact_tags values ($1,$2) on conflict do nothing returning contact_id", [contactId, t.id]);
  if (inserted.length) {
    await enrollForTag(db, contactId, name);
    await logEvent(db, contactId, "tag.added", { tag: name });
  }
}

export async function removeTag(db: Db, contactId: number, tag: string) {
  const removed = await db.query(
    "delete from contact_tags where contact_id = $1 and tag_id = (select id from tags where name = $2) returning contact_id",
    [contactId, tag],
  );
  if (removed.length) await logEvent(db, contactId, "tag.removed", { tag });
  return removed.length > 0;
}

/**
 * Moves a deal to a stage (the contact's newest deal, or a new one if they have
 * none). A won stage marks the contact as a client. Returns false if no such stage.
 */
export async function moveContactToStage(db: Db, contactId: number, opts: { dealId?: number; stageId?: number; stageName?: string }) {
  const [stage] = await db.query<{ id: number; name: string; is_won: boolean }>(
    opts.stageId ? "select id, name, is_won from stages where id = $1" : "select id, name, is_won from stages where name = $1",
    [opts.stageId ?? opts.stageName],
  );
  if (!stage) return false;
  const [deal] = await db.query<{ id: number; stage_id: number }>(
    opts.dealId
      ? "select id, stage_id from deals where id = $1 and contact_id = $2"
      : "select id, stage_id from deals where contact_id = $2 and $1::int is null order by updated_at desc limit 1",
    [opts.dealId ?? null, contactId],
  );
  if (deal?.stage_id === stage.id) return true;
  if (deal) {
    await db.query("update deals set stage_id = $2, updated_at = now() where id = $1", [deal.id, stage.id]);
  } else {
    await db.query("insert into deals (contact_id, stage_id, title) values ($1, $2, 'Coaching')", [contactId, stage.id]);
  }
  if (stage.is_won) await db.query("update contacts set lifecycle = 'client' where id = $1 and lifecycle = 'lead'", [contactId]);
  await logEvent(db, contactId, "deal.stage_changed", { deal_id: deal?.id, stage: stage.name });
  return true;
}

export type ContactInput = {
  email: string;
  first_name?: string;
  last_name?: string;
  phone?: string;
  source?: string;
  consent?: boolean;
  utm?: Record<string, string>;
};

/** Insert or update by email (emails are case-insensitive). Returns id and whether it was new. */
export async function upsertContact(db: Db, input: ContactInput) {
  const email = input.email.trim().toLowerCase();
  const [existing] = await db.query<{ id: number }>("select id from contacts where email = $1", [email]);
  if (existing) {
    await db.query(
      `update contacts set
         first_name = coalesce(nullif($2,''), first_name),
         last_name  = coalesce(nullif($3,''), last_name),
         phone      = coalesce(nullif($4,''), phone),
         updated_at = now()
       where id = $1`,
      [existing.id, input.first_name ?? "", input.last_name ?? "", input.phone ?? ""],
    );
    return { id: existing.id, created: false };
  }
  const [c] = await db.query<{ id: number }>(
    `insert into contacts (email, first_name, last_name, phone, source, consent_at, utm)
     values ($1,$2,$3,$4,$5,$6,$7) returning id`,
    [
      email,
      input.first_name?.trim() ?? "",
      input.last_name?.trim() ?? "",
      input.phone?.trim() ?? "",
      input.source ?? "manual",
      input.consent ? new Date().toISOString() : null,
      JSON.stringify(input.utm ?? {}),
    ],
  );
  await logEvent(db, c.id, "contact.created", { source: input.source ?? "manual" });
  return { id: c.id, created: true };
}
