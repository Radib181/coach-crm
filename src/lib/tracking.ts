import "server-only";
import type { Db } from "./db";
import { logEvent } from "./events";

/** First open only: records opened_at and logs one email.opened event. */
export async function recordOpen(db: Db, sendId: number) {
  const rows = await db.query<{ contact_id: number; subject: string }>(
    "update email_sends set opened_at = now() where id = $1 and opened_at is null and status = 'sent' returning contact_id, subject",
    [sendId],
  );
  if (rows[0]) await logEvent(db, rows[0].contact_id, "email.opened", { subject: rows[0].subject, send_id: sendId });
}

/** A click also counts as an open (images are often blocked). */
export async function recordClick(db: Db, sendId: number, url: string) {
  await recordOpen(db, sendId);
  const rows = await db.query<{ contact_id: number }>(
    "update email_sends set clicked_at = coalesce(clicked_at, now()) where id = $1 returning contact_id",
    [sendId],
  );
  if (rows[0]) await logEvent(db, rows[0].contact_id, "email.clicked", { url, send_id: sendId });
}
