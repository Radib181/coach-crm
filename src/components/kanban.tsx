"use client";

import Link from "next/link";
import { useOptimistic, startTransition } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { moveDealAction } from "@/lib/actions";
import type { DealCard, Stage } from "@/lib/data";
import { money } from "@/lib/format";

export function Kanban({ stages, deals }: { stages: Stage[]; deals: DealCard[] }) {
  const [items, moveLocal] = useOptimistic(deals, (state, m: { id: number; stage: number }) =>
    state.map((d) => (d.id === m.id ? { ...d, stage_id: m.stage } : d)),
  );
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );

  function onDragEnd(e: DragEndEvent) {
    const id = Number(e.active.id);
    const stage = Number(e.over?.id);
    if (!stage || items.find((d) => d.id === id)?.stage_id === stage) return;
    startTransition(async () => {
      moveLocal({ id, stage });
      await moveDealAction(id, stage);
    });
  }

  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <div className="flex gap-3 overflow-x-auto pb-4">
        {stages.map((s) => {
          const col = items.filter((d) => d.stage_id === s.id);
          return (
            <Column key={s.id} stage={s} total={col.reduce((a, d) => a + d.value_cents, 0)} count={col.length}>
              {col.map((d) => <Card key={d.id} deal={d} />)}
            </Column>
          );
        })}
      </div>
    </DndContext>
  );
}

function Column({ stage, total, count, children }: { stage: Stage; total: number; count: number; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  return (
    <section
      ref={setNodeRef}
      aria-label={stage.name}
      className={`flex w-64 shrink-0 flex-col rounded-xl border p-2 transition-colors ${isOver ? "border-brand bg-brand-soft" : "border-line bg-background"}`}
    >
      <header className="flex items-baseline justify-between px-2 py-1.5">
        <h2 className="text-sm font-medium">
          {stage.name} <span className="text-muted">{count}</span>
        </h2>
        <span className="text-xs tabular-nums text-muted">{money(total)}</span>
      </header>
      <div className="flex min-h-24 flex-col gap-2">{children}</div>
    </section>
  );
}

function Card({ deal }: { deal: DealCard }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: deal.id });
  return (
    <article
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined}
      className={`card cursor-grab touch-none p-3 text-sm active:cursor-grabbing ${isDragging ? "relative z-10 shadow-lg" : ""}`}
    >
      <Link href={`/contacts/${deal.contact_id}`} className="font-medium hover:underline" onPointerDown={(e) => e.stopPropagation()}>
        {deal.contact_name || deal.email}
      </Link>
      <div className="mt-0.5 flex justify-between text-xs text-muted">
        <span className="truncate">{deal.title}</span>
        <span className="tabular-nums">{money(deal.value_cents)}</span>
      </div>
    </article>
  );
}
