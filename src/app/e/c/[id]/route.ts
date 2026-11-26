import { getDb } from "@/lib/db";
import { clickSig, getSettings } from "@/lib/email-engine";
import { recordClick } from "@/lib/tracking";

// Click tracking: verify the signature (so this can't be used as an open
// redirect), record the click, then send the reader on to the real link.
export async function GET(req: Request, ctx: RouteContext<"/e/c/[id]">) {
  const id = Number((await ctx.params).id);
  const sp = new URL(req.url).searchParams;
  const url = sp.get("u") ?? "";
  const s = sp.get("s") ?? "";
  if (!Number.isInteger(id) || !/^https?:\/\//.test(url)) return new Response("Invalid link", { status: 400 });
  const db = await getDb();
  if (clickSig((await getSettings(db)).secret, id, url) !== s) return new Response("Invalid link", { status: 400 });
  try {
    await recordClick(db, id, url);
  } catch (e) {
    console.error("[track:click]", e);
  }
  return Response.redirect(url, 302);
}
