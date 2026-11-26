import Link from "next/link";
import { AlertTriangle, Plus } from "lucide-react";
import { getEmailOverview } from "@/lib/data";
import { timeAgo } from "@/lib/format";
import { SettingsForm } from "@/components/email-forms";

const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(1)}%` : "—");

export default async function EmailPage() {
  const { stats, broadcasts, settings } = await getEmailOverview();
  const live = Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Email</h1>
          <p className="text-sm text-muted">One-off broadcasts to your list. Automated series live in <Link href="/sequences" className="text-brand hover:underline">Sequences</Link>.</p>
        </div>
        <Link href="/email/new" className="btn-primary"><Plus className="size-4" aria-hidden /> New broadcast</Link>
      </header>

      {!live && (
        <p className="flex items-start gap-2 rounded-lg border border-[#eda100]/40 bg-[#eda100]/10 px-3 py-2 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-[#a06c00]" aria-hidden />
          Test mode: emails are recorded here and printed to the server console, not delivered. Add RESEND_API_KEY and EMAIL_FROM to .env.local to send for real.
        </p>
      )}
      {!settings.address && (
        <p className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
          Add your mailing address below before sending to real people. It&apos;s legally required in marketing emails.
        </p>
      )}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Last 30 days">
        <Stat label="Emails sent · 30 days" value={stats.sent.toLocaleString()} sub={stats.queued ? `${stats.queued} queued` : "nothing queued"} />
        <Stat label="Open rate" value={pct(stats.opened, stats.sent)} sub={`${stats.opened} opened`} />
        <Stat label="Click rate" value={pct(stats.clicked, stats.sent)} sub={`${stats.clicked} clicked`} />
        <Stat label="Unsubscribes · 30 days" value={String(stats.unsubs)} sub="honoured immediately" />
      </section>

      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <section className="card overflow-x-auto">
          <h2 className="px-4 pt-4 font-medium">Broadcasts</h2>
          <table className="mt-2 w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="px-4 py-2 font-medium">Subject</th>
                <th className="px-4 py-2 font-medium">Audience</th>
                <th className="px-4 py-2 text-right font-medium">Sent</th>
                <th className="px-4 py-2 text-right font-medium">Opened</th>
                <th className="px-4 py-2 text-right font-medium">Clicked</th>
              </tr>
            </thead>
            <tbody>
              {broadcasts.map((b) => (
                <tr key={b.id} className="border-b border-line last:border-0 hover:bg-background">
                  <td className="px-4 py-2.5">
                    <Link href={`/email/${b.id}`} className="font-medium hover:underline">{b.subject}</Link>
                    <div className="text-xs text-muted">{b.status === "sent" ? `Sent ${timeAgo(b.created_at)}` : "Sending…"}</div>
                  </td>
                  <td className="px-4 py-2.5 text-muted">{b.segment_tag ? `Tag: ${b.segment_tag}` : "Everyone"}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{b.sent}/{b.recipients}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{pct(b.opened, b.sent)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{pct(b.clicked, b.sent)}</td>
                </tr>
              ))}
              {broadcasts.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-10 text-center text-muted">No broadcasts yet. <Link href="/email/new" className="text-brand hover:underline">Write your first one</Link>.</td></tr>
              )}
            </tbody>
          </table>
        </section>
        <section className="card p-4">
          <h2 className="mb-3 font-medium">Sender details</h2>
          <SettingsForm businessName={settings.business_name} address={settings.address} notifyEmail={settings.notify_email ?? ""} />
        </section>
      </div>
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
