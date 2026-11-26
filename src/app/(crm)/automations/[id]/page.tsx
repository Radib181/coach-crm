import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Check, Clock, X } from "lucide-react";
import { getAutomation } from "@/lib/data";
import { deleteAutomationAction } from "@/lib/actions";
import { ACTIONS } from "@/lib/automation-types";
import { timeAgo } from "@/lib/format";
import { AutomationBuilder } from "@/components/automation-builder";

const STATUS_STYLE: Record<string, string> = {
  completed: "text-brand",
  waiting: "text-[#a06c00]",
  running: "text-muted",
  failed: "text-danger",
  stopped: "text-muted",
};

export default async function AutomationPage({ params }: PageProps<"/automations/[id]">) {
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const data = await getAutomation(id);
  if (!data) notFound();
  const { auto, runs, options } = data;

  return (
    <div className="space-y-6">
      <Link href="/automations" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Automations
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{auto.name}</h1>
          <p className="text-sm text-muted">Changes apply to new runs. Contacts already waiting continue with the updated steps.</p>
        </div>
        <form action={deleteAutomationAction.bind(null, auto.id)}>
          <button className="btn-ghost text-danger">Delete</button>
        </form>
      </header>

      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <AutomationBuilder
          id={auto.id}
          initial={{ name: auto.name, active: auto.active, run_once: auto.run_once, trigger: auto.trigger, conditions: auto.conditions, actions: auto.actions }}
          options={options}
        />

        <section className="card h-fit p-4">
          <h2 className="mb-3 font-medium">Recent runs</h2>
          <ul className="space-y-4">
            {runs.map((r) => (
              <li key={r.id} className="text-sm">
                <div className="flex items-baseline justify-between gap-2">
                  <Link href={`/contacts/${r.contact_id}`} className="truncate font-medium hover:underline">{r.name || r.email}</Link>
                  <span className={`shrink-0 text-xs capitalize ${STATUS_STYLE[r.status] ?? ""}`}>{r.status}</span>
                </div>
                <div className="text-xs text-muted">
                  {timeAgo(r.created_at)}
                  {r.status === "waiting" && r.next_run_at && ` · resumes ${new Date(r.next_run_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`}
                </div>
                <ol className="mt-1.5 space-y-1 border-l border-line pl-3">
                  {r.log.map((l, i) => (
                    <li key={i} className="flex gap-1.5 text-xs">
                      {l.action === "wait" ? (
                        <Clock className="mt-0.5 size-3 shrink-0 text-muted" aria-hidden />
                      ) : l.ok ? (
                        <Check className="mt-0.5 size-3 shrink-0 text-brand" aria-hidden />
                      ) : (
                        <X className="mt-0.5 size-3 shrink-0 text-danger" aria-hidden />
                      )}
                      <span>
                        <span className="text-muted">{ACTIONS[l.action as keyof typeof ACTIONS] ?? l.action}:</span> {l.note}
                      </span>
                    </li>
                  ))}
                </ol>
              </li>
            ))}
            {runs.length === 0 && <li className="text-sm text-muted">No runs yet. Runs appear here the moment the trigger happens.</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}
