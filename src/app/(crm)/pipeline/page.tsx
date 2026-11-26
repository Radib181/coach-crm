import { getPipeline } from "@/lib/data";
import { Kanban } from "@/components/kanban";

export default async function PipelinePage() {
  const { stages, deals } = await getPipeline();
  return (
    <div className="mx-auto max-w-[1600px]">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <h1 className="text-[28px] font-medium leading-tight">Pipeline</h1>
        <p className="text-[13px] text-muted">Drag a deal to another stage. Moving it to Client marks the contact as a client.</p>
      </header>
      <Kanban stages={stages} deals={deals} />
    </div>
  );
}
