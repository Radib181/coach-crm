import Link from "next/link";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { getDashboard } from "@/lib/data";
import { describeEvent, money, timeAgo } from "@/lib/format";
import { LeadsChart } from "@/components/leads-chart";

export default async function DashboardPage() {
  const { kpi, daily, bySource, pipeline, recent, funnels } = await getDashboard();
  const views = funnels.reduce((a, f) => a + f.views, 0);
  const optins = funnels.reduce((a, f) => a + f.submissions, 0);
  const optinRate = views ? (optins / views) * 100 : 0;
  const delta = kpi.leads_7 - kpi.leads_prev_7;
  const maxSource = Math.max(1, ...bySource.map((s) => s.n));
  const maxStage = Math.max(1, ...pipeline.map((s) => s.deals));

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Dashboard</h1>
          <p className="text-sm text-muted">{kpi.total} contacts in your CRM</p>
        </div>
        <Link href="/contacts" className="btn-ghost">View contacts</Link>
      </header>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Key numbers">
        <Tile label="New leads · 7 days" value={kpi.leads_7}>
          <span className={`inline-flex items-center gap-0.5 ${delta >= 0 ? "text-brand" : "text-danger"}`}>
            {delta >= 0 ? <ArrowUpRight className="size-3.5" aria-hidden /> : <ArrowDownRight className="size-3.5" aria-hidden />}
            {delta >= 0 ? "+" : ""}
            {delta} vs previous 7 days
          </span>
        </Tile>
        <Tile label="Funnel opt-in rate" value={`${optinRate.toFixed(1)}%`}>
          {optins} opt-ins from {views.toLocaleString()} views
        </Tile>
        <Tile label="Discovery calls · 30 days" value={kpi.calls_30}>
          {kpi.clients_30} became clients
        </Tile>
        <Tile label="Revenue this month" value={money(kpi.revenue_mtd_cents)}>
          from Stripe payments
        </Tile>
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <div className="card p-4 lg:col-span-2">
          <h2 className="font-medium">New leads per day</h2>
          <p className="mb-3 text-xs text-muted">Last 30 days · {kpi.leads_30} total</p>
          <LeadsChart data={daily} />
        </div>
        <div className="card p-4">
          <h2 className="font-medium">Lead sources</h2>
          <p className="mb-3 text-xs text-muted">Last 30 days</p>
          <ul className="space-y-2.5">
            {bySource.map((s) => (
              <li key={s.source} className="text-sm">
                <div className="mb-1 flex justify-between">
                  <span className="capitalize">{s.source}</span>
                  <span className="tabular-nums text-muted">{s.n}</span>
                </div>
                <div className="h-2 rounded-full bg-background">
                  <div className="h-2 rounded-full bg-[#2a78d6]" style={{ width: `${(s.n / maxSource) * 100}%` }} />
                </div>
              </li>
            ))}
            {bySource.length === 0 && <li className="text-sm text-muted">No leads yet.</li>}
          </ul>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <div className="card p-4 lg:col-span-2">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="font-medium">Pipeline</h2>
            <Link href="/pipeline" className="text-xs text-brand hover:underline">Open board</Link>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="pb-2 font-medium">Stage</th>
                <th className="pb-2 font-medium">Deals</th>
                <th className="pb-2 text-right font-medium">Value</th>
              </tr>
            </thead>
            <tbody>
              {pipeline.map((s) => (
                <tr key={s.name} className="border-t border-line">
                  <td className="w-36 py-2">{s.name}</td>
                  <td className="py-2">
                    <div className="flex items-center gap-2">
                      <div className="h-2 rounded-full bg-[#2a78d6]" style={{ width: `${(s.deals / maxStage) * 70}%`, minWidth: s.deals ? 4 : 0 }} />
                      <span className="tabular-nums text-muted">{s.deals}</span>
                    </div>
                  </td>
                  <td className="py-2 text-right tabular-nums">{money(s.value_cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card p-4">
          <h2 className="mb-3 font-medium">Recent activity</h2>
          <ul className="space-y-3">
            {recent.map((e) => (
              <li key={e.id} className="text-sm">
                <Link href={`/contacts/${e.contact_id}`} className="font-medium hover:underline">{e.name || "Contact"}</Link>
                <div className="flex justify-between gap-2 text-xs text-muted">
                  <span className="truncate">{describeEvent(e.type)}</span>
                  <span className="shrink-0">{timeAgo(e.occurred_at)}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}

function Tile({ label, value, children }: { label: string; value: string | number; children: React.ReactNode }) {
  return (
    <div className="card p-4">
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      <div className="mt-1 text-xs text-muted">{children}</div>
    </div>
  );
}
