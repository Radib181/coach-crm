import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getBroadcast } from "@/lib/data";
import { fullName, timeAgo } from "@/lib/format";

const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(1)}%` : "—");

export default async function BroadcastPage({ params }: PageProps<"/email/[id]">) {
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const data = await getBroadcast(id);
  if (!data) notFound();
  const { broadcast: b, sends } = data;
  const sent = sends.filter((s) => s.status === "sent").length;
  const opened = sends.filter((s) => s.opened_at).length;
  const clicked = sends.filter((s) => s.clicked_at).length;
  const failed = sends.filter((s) => s.status === "failed").length;
  const queued = sends.filter((s) => s.status === "queued" || s.status === "sending").length;

  return (
    <div className="space-y-6">
      <Link href="/email" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Email
      </Link>
      <header>
        <h1 className="text-2xl font-semibold">{b.subject}</h1>
        <p className="text-sm text-muted">
          {b.segment_tag ? `Tagged ${b.segment_tag}` : "Everyone subscribed"} · {b.recipients} recipients · created {timeAgo(b.created_at)}
          {queued > 0 && ` · ${queued} still sending`}
        </p>
      </header>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Delivered" value={`${sent}`} sub={failed ? `${failed} failed` : "no failures"} />
        <Stat label="Open rate" value={pct(opened, sent)} sub={`${opened} opened`} />
        <Stat label="Click rate" value={pct(clicked, sent)} sub={`${clicked} clicked`} />
        <Stat label="Click-to-open" value={pct(clicked, opened)} sub="of people who opened" />
      </section>

      <section className="card overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="px-4 py-2 font-medium">Recipient</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2 font-medium">Opened</th>
              <th className="px-4 py-2 font-medium">Clicked</th>
              <th className="px-4 py-2 text-right font-medium">Email</th>
            </tr>
          </thead>
          <tbody>
            {sends.map((s) => (
              <tr key={s.id} className="border-b border-line last:border-0">
                <td className="px-4 py-2">
                  <Link href={`/contacts/${s.contact_id}`} className="font-medium hover:underline">{fullName({ first_name: s.name, last_name: "", email: s.email })}</Link>
                  <div className="text-xs text-muted">{s.email}</div>
                </td>
                <td className={`px-4 py-2 capitalize ${s.status === "failed" ? "text-danger" : ""}`} title={s.error ?? undefined}>{s.status}</td>
                <td className="px-4 py-2 text-muted">{s.opened_at ? timeAgo(s.opened_at) : "—"}</td>
                <td className="px-4 py-2 text-muted">{s.clicked_at ? timeAgo(s.clicked_at) : "—"}</td>
                <td className="px-4 py-2 text-right">
                  {s.status === "sent" && <Link href={`/email/sends/${s.id}`} className="text-brand hover:underline">View</Link>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="card p-4">
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      <div className="mt-1 text-xs text-muted">{sub}</div>
    </div>
  );
}
