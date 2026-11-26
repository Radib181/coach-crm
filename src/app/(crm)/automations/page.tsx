import Link from "next/link";
import { Plus } from "lucide-react";
import { listAutomations } from "@/lib/data";
import { createAutomationAction, toggleAutomationAction } from "@/lib/actions";
import { describeAction, describeTrigger } from "@/lib/automation-types";
import { timeAgo } from "@/lib/format";

export default async function AutomationsPage() {
  const autos = await listAutomations();
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Automations</h1>
          <p className="text-sm text-muted">When something happens to a contact, do something for you: tag them, move their deal, email them, alert you.</p>
        </div>
        <form action={createAutomationAction}>
          <button className="btn-primary"><Plus className="size-4" aria-hidden /> New automation</button>
        </form>
      </header>

      <ul className="space-y-3">
        {autos.map((a) => (
          <li key={a.id} className="card flex flex-wrap items-start gap-4 p-4">
            <div className="min-w-0 flex-1">
              <Link href={`/automations/${a.id}`} className="font-medium hover:underline">{a.name}</Link>
              <p className="mt-0.5 text-sm text-muted">{describeTrigger(a.trigger)}</p>
              <p className="mt-2 flex flex-wrap gap-1.5 text-xs">
                {a.actions.map((x, i) => (
                  <span key={i} className={x.type === "wait" ? "rounded-full border border-dashed border-line px-2 py-0.5 text-muted" : "chip"}>
                    {describeAction(x)}
                  </span>
                ))}
              </p>
            </div>
            <div className="text-right text-xs text-muted">
              <div>{a.runs} run{a.runs === 1 ? "" : "s"}{a.waiting ? ` · ${a.waiting} waiting` : ""}</div>
              {a.failed > 0 && <div className="text-danger">{a.failed} failed</div>}
              <div>{a.last_run ? `last ${timeAgo(a.last_run)}` : "never run"}</div>
            </div>
            <form action={toggleAutomationAction.bind(null, a.id, !a.active)}>
              <button
                role="switch"
                aria-checked={a.active}
                aria-label={`${a.name}: ${a.active ? "on" : "off"}`}
                className={`relative h-6 w-11 rounded-full transition-colors ${a.active ? "bg-brand" : "bg-line"}`}
              >
                <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${a.active ? "left-[22px]" : "left-0.5"}`} />
              </button>
            </form>
          </li>
        ))}
        {autos.length === 0 && <li className="text-muted">No automations yet.</li>}
      </ul>
    </div>
  );
}
