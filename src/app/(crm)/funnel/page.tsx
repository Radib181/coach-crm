import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { listFunnels } from "@/lib/data";
import { FunnelEditor } from "@/components/funnel-forms";

export default async function FunnelPage() {
  const funnels = await listFunnels();
  const f = funnels[0];
  if (!f) return <p className="text-muted">No funnel yet.</p>;
  const rate = f.views ? (f.submissions / f.views) * 100 : 0;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Funnel</h1>
          <p className="text-sm text-muted">Your one-page opt-in. Every sign-up lands in Contacts, gets tagged, opens a Lead deal and receives the welcome email.</p>
        </div>
        <Link href={`/f/${f.slug}`} target="_blank" className="btn-primary">
          Open live page <ExternalLink className="size-4" aria-hidden />
        </Link>
      </header>

      <section className="grid grid-cols-3 gap-3" aria-label="Funnel stats">
        <Stat label="Page views" value={f.views.toLocaleString()} />
        <Stat label="Opt-ins" value={f.submissions.toLocaleString()} />
        <Stat label="Conversion" value={`${rate.toFixed(1)}%`} />
      </section>

      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <section className="card p-4">
          <h2 className="mb-3 font-medium">Edit page</h2>
          <FunnelEditor funnel={f} />
        </section>
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-4 py-2 text-xs text-muted">
            <span>Preview · /f/{f.slug}</span>
            <span>Save to refresh</span>
          </div>
          <iframe src={`/f/${f.slug}?preview=1`} title="Funnel preview" className="h-[640px] w-full bg-white" />
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="card p-4">
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums">{value}</div>
    </div>
  );
}
