import { getDb } from "@/lib/db";
import { getSettings, unsubscribeContact, verifyUnsubscribeToken } from "@/lib/email-engine";

// RFC 8058 one-click unsubscribe: Gmail/Yahoo POST here from their
// "Unsubscribe" button (List-Unsubscribe-Post header).
export async function POST(_req: Request, ctx: RouteContext<"/api/unsubscribe/[token]">) {
  const { token } = await ctx.params;
  const db = await getDb();
  const id = verifyUnsubscribeToken((await getSettings(db)).secret, token);
  if (!id) return new Response("Invalid token", { status: 400 });
  await unsubscribeContact(db, id, "one-click");
  return new Response("Unsubscribed", { status: 200 });
}
