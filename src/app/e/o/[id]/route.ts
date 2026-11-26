import { getDb } from "@/lib/db";
import { recordOpen } from "@/lib/tracking";

// 1×1 transparent GIF used as the open-tracking pixel.
const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

export async function GET(_req: Request, ctx: RouteContext<"/e/o/[id]">) {
  const id = Number((await ctx.params).id);
  if (Number.isInteger(id)) {
    try {
      await recordOpen(await getDb(), id);
    } catch (e) {
      console.error("[track:open]", e);
    }
  }
  return new Response(GIF, {
    headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, max-age=0" },
  });
}
