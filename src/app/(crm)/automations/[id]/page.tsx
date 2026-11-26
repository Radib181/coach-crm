import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getAutomation } from "@/lib/data";
import { deleteAutomationAction } from "@/lib/actions";
import { FlowBuilder } from "@/components/flow-builder";

export default async function AutomationPage({ params }: PageProps<"/automations/[id]">) {
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const data = await getAutomation(id);
  if (!data) notFound();
  const { auto, flow, runs, stats, options } = data;

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/automations" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden /> Automations
        </Link>
        <form action={deleteAutomationAction.bind(null, auto.id)}>
          <button className="btn-ghost text-danger">Delete automation</button>
        </form>
      </header>

      <FlowBuilder
        id={auto.id}
        initial={{ name: auto.name, active: auto.active, run_once: auto.run_once, flow }}
        options={options}
        runs={runs}
        stats={stats}
      />
    </div>
  );
}
