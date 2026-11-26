import { getPipeline } from "@/lib/data";
import { Kanban } from "@/components/kanban";

export default async function PipelinePage() {
  const { stages, deals } = await getPipeline();
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Pipeline</h1>
        <p className="text-sm text-muted">Drag a card to move it. Moving to Client marks the contact as a client.</p>
      </header>
      <Kanban stages={stages} deals={deals} />
    </div>
  );
}
