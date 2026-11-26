import Link from "next/link";
import { listSequences } from "@/lib/data";
import { createSequenceAction } from "@/lib/actions";

export default async function SequencesPage() {
  const sequences = await listSequences();
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Sequences</h1>
        <p className="text-sm text-muted">Automated email series. A contact starts one when its trigger tag is added — by the funnel, an import, or you.</p>
      </header>

      <div className="grid gap-6 xl:grid-cols-[1fr_300px]">
        <section className="space-y-3">
          {sequences.map((s) => (
            <Link key={s.id} href={`/sequences/${s.id}`} className="card block p-4 hover:border-brand/40">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-medium">{s.name}</h2>
                <span className={`text-xs ${s.active ? "text-brand" : "text-muted"}`}>{s.active ? "Active" : "Paused"}</span>
              </div>
              <p className="mt-0.5 text-sm text-muted">
                Starts on tag <span className="chip">{s.trigger_tag}</span> · {s.steps} email{s.steps === 1 ? "" : "s"}
              </p>
              <dl className="mt-3 grid grid-cols-4 gap-2 text-sm">
                <Metric label="In progress" value={s.active_n} />
                <Metric label="Completed" value={s.completed_n} />
                <Metric label="Emails sent" value={s.sent} />
                <Metric label="Open rate" value={s.sent ? `${((s.opened / s.sent) * 100).toFixed(0)}%` : "—"} />
              </dl>
            </Link>
          ))}
          {sequences.length === 0 && <p className="text-muted">No sequences yet.</p>}
        </section>

        <section className="card h-fit p-4">
          <h2 className="mb-3 font-medium">New sequence</h2>
          <form action={createSequenceAction} className="space-y-3">
            <div>
              <label className="label" htmlFor="ns-name">Name</label>
              <input id="ns-name" name="name" placeholder="Webinar follow-up" className="input" required />
            </div>
            <div>
              <label className="label" htmlFor="ns-tag">Starts when this tag is added</label>
              <input id="ns-tag" name="trigger_tag" placeholder="webinar" className="input" required />
            </div>
            <button className="btn-primary w-full justify-center">Create</button>
          </form>
        </section>
      </div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: number | string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  );
}
