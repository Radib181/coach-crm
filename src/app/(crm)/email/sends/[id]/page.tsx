import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getSend } from "@/lib/data";
import { timeAgo } from "@/lib/format";

/** Shows exactly what one contact received (rendered HTML stored at send time). */
export default async function SendPage({ params }: PageProps<"/email/sends/[id]">) {
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const s = await getSend(id);
  if (!s) notFound();
  const back = s.broadcast_id
    ? { href: `/email/${s.broadcast_id}`, label: "Broadcast" }
    : s.sequence_id
      ? { href: `/sequences/${s.sequence_id}`, label: s.sequence_name ?? "Sequence" }
      : { href: `/contacts/${s.contact_id}`, label: "Contact" };

  return (
    <div className="space-y-4">
      <Link href={back.href} className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> {back.label}
      </Link>
      <header>
        <h1 className="text-xl font-semibold">{s.subject}</h1>
        <p className="text-sm text-muted">
          To <Link href={`/contacts/${s.contact_id}`} className="text-brand hover:underline">{s.name || s.email}</Link> &lt;{s.email}&gt; ·{" "}
          <span className="capitalize">{s.status}</span>
          {s.sent_at && ` ${timeAgo(s.sent_at)}`} via {s.provider ?? "—"}
          {s.opened_at && ` · opened ${timeAgo(s.opened_at)}`}
          {s.clicked_at && ` · clicked ${timeAgo(s.clicked_at)}`}
        </p>
        {s.error && <p className="text-sm text-danger">{s.error}</p>}
      </header>
      {s.html ? (
        // Scripts stay blocked by the sandbox. The tracking pixel is stripped so viewing here isn't counted as an open.
        <iframe title="Sent email" srcDoc={s.html.replace(/<img[^>]+\/e\/o\/[^>]+>/, "")} sandbox="allow-same-origin" className="card h-[640px] w-full bg-[#f4f1ea]" />
      ) : (
        <p className="text-muted">Not rendered yet.</p>
      )}
    </div>
  );
}
