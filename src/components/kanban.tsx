"use client";

import Link from "next/link";
import { useId, useOptimistic, useState, startTransition } from "react";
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
import { Check } from "lucide-react";
import { moveDealAction } from "@/lib/actions";
import type { DealCard, Stage } from "@/lib/data";
import { money } from "@/lib/format";

/** After this many days in one open stage, a deal is flagged for a follow-up. */
const FOLLOW_UP_DAYS = 14;

// Open stages get neutral steps that darken toward closing; won stages carry the brand green.
const OPEN_TONES = ["#c9c5bb", "#aca79b", "#8f8a7e", "#767165", "#5f5b51"];
const WON_TONES = ["#2f5d50", "#6f9a8b", "#a5c2b7"];

function stageTones(stages: Stage[]) {
  let o = 0;
  let w = 0;
  return new Map(stages.map((s) => [s.id, s.is_won ? WON_TONES[w++ % WON_TONES.length] : OPEN_TONES[Math.min(o++, OPEN_TONES.length - 1)]]));
}

export function Kanban({ stages, deals }: { stages: Stage[]; deals: DealCard[] }) {
  const [items, moveLocal] = useOptimistic(deals, (state, m: { id: number; stage: number }) =>
    state.map((d) => (d.id === m.id ? { ...d, stage_id: m.stage, days_in_stage: 0 } : d)),
  );
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );
  // A stable id keeps dnd-kit's accessibility ids the same on server and client.
  const dndId = useId();

  function onDragEnd(e: DragEndEvent) {
    const id = Number(e.active.id);
    const stage = Number(e.over?.id);
    if (!stage || items.find((d) => d.id === id)?.stage_id === stage) return;
    startTransition(async () => {
      moveLocal({ id, stage });
      await moveDealAction(id, stage);
    });
  }

  const tones = stageTones(stages);
  const won = new Set(stages.filter((s) => s.is_won).map((s) => s.id));
  const byStage = stages.map((s) => {
    const col = items.filter((d) => d.stage_id === s.id);
    return { stage: s, deals: col, total: col.reduce((a, d) => a + d.value_cents, 0) };
  });

  return (
    <DndContext id={dndId} sensors={sensors} onDragEnd={onDragEnd}>
      <Summary columns={byStage} tones={tones} won={won} />
      <div className="overflow-x-auto pb-4">
        <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(208px, 1fr))` }}>
          {byStage.map(({ stage, deals: col, total }) => (
            <Column key={stage.id} stage={stage} tone={tones.get(stage.id)!} total={total} count={col.length}>
              {col.map((d) => <Card key={d.id} deal={d} won={stage.is_won} />)}
            </Column>
          ))}
        </div>
      </div>
    </DndContext>
  );
}

// ---------- Where the money sits ----------

function Summary({ columns, tones, won }: { columns: { stage: Stage; deals: DealCard[]; total: number }[]; tones: Map<number, string>; won: Set<number> }) {
  const all = columns.reduce((a, c) => a + c.total, 0);
  const open = columns.filter((c) => !won.has(c.stage.id));
  const openValue = open.reduce((a, c) => a + c.total, 0);
  const openCount = open.reduce((a, c) => a + c.deals.length, 0);
  const wonValue = all - openValue;
  const stale = open.reduce((a, c) => a + c.deals.filter((d) => d.days_in_stage >= FOLLOW_UP_DAYS).length, 0);

  return (
    <section aria-label="Pipeline value by stage" className="card mb-4 p-5">
      <dl className="flex flex-wrap gap-x-12 gap-y-4">
        <Figure label="Open pipeline" value={money(openValue)} note={`${openCount} deal${openCount === 1 ? "" : "s"} in progress`} />
        <Figure label="Won" value={money(wonValue)} note={`${all ? Math.round((wonValue / all) * 100) : 0}% of all deal value`} accent />
        <Figure
          label="Needs a follow-up"
          value={String(stale)}
          note={`open deal${stale === 1 ? "" : "s"} unmoved for ${FOLLOW_UP_DAYS}+ days`}
        />
      </dl>

      {/* One bar, each stage's share of all deal value */}
      <div className="mt-5 flex h-3 gap-0.5 overflow-hidden rounded-md bg-background" role="img" aria-label={columns.map((c) => `${c.stage.name} ${money(c.total)}`).join(", ")}>
        {columns.filter((c) => c.total > 0).map((c) => (
          <div
            key={c.stage.id}
            className="h-full transition-[flex-grow] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] first:rounded-l-md last:rounded-r-md"
            style={{ flexGrow: c.total, flexBasis: 0, background: tones.get(c.stage.id) }}
            title={`${c.stage.name}: ${money(c.total)}`}
          />
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-[13px]">
        {columns.map((c) => (
          <li key={c.stage.id} className="flex items-center gap-2">
            <span className="size-2 rounded-sm" style={{ background: tones.get(c.stage.id) }} aria-hidden />
            <span className="text-muted">{c.stage.name}</span>
            <span className="font-mono tabular-nums">{money(c.total)}</span>
            <span className="font-mono text-xs tabular-nums text-muted">{all ? Math.round((c.total / all) * 100) : 0}%</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Figure({ label, value, note, accent }: { label: string; value: string; note: string; accent?: boolean }) {
  return (
    <div>
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className={`mt-1 text-[28px] font-medium leading-none tabular-nums ${accent ? "text-brand" : ""}`}>{value}</dd>
      <dd className="mt-2 text-xs text-muted">{note}</dd>
    </div>
  );
}

// ---------- Board ----------

function Column({ stage, tone, total, count, children }: { stage: Stage; tone: string; total: number; count: number; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  const surface = isOver
    ? "border-brand bg-brand-soft"
    : stage.is_won ? "border-[#d5e3dc] bg-[#eef4f0]" : "border-line bg-[#f0efea]";
  return (
    <section
      ref={setNodeRef}
      aria-label={stage.name}
      className={`flex min-w-0 flex-col rounded-2xl border p-2 transition-colors duration-150 ${surface}`}
    >
      <header className="px-2 pb-3 pt-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <span className="size-2 shrink-0 rounded-sm" style={{ background: tone }} aria-hidden />
          <span className="truncate">{stage.name}</span>
          {stage.is_won && <Check className="size-4 shrink-0 text-brand" strokeWidth={1.75} aria-label="Won stage" />}
        </h2>
        <p className="mt-1 flex justify-between font-mono text-xs tabular-nums text-muted">
          <span>{count} deal{count === 1 ? "" : "s"}</span>
          <span>{money(total)}</span>
        </p>
      </header>
      <div className="flex min-h-28 flex-col gap-2">
        {children}
        {count === 0 && (
          <p className="grid min-h-24 place-items-center rounded-lg border border-dashed border-[#d6d3cb] px-3 text-center text-xs text-muted">
            Drop a deal here
          </p>
        )}
      </div>
    </section>
  );
}

function initials(name: string) {
  const parts = name.split(/[\s@.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase();
}

// Demo contacts (@example.com) get a stock portrait matched to their first name,
// so the demo board looks lived-in. Real contacts always show initials.
const WOMEN = new Set(["maya", "priya", "elena", "grace", "aisha", "hana", "zoe", "chloe", "amara", "ines"]);
const MEN = new Set(["omar", "leo", "noah", "lucas", "ravi", "daniel", "ben"]);

function demoPhoto(deal: DealCard) {
  if (!deal.email.endsWith("@example.com")) return null;
  const first = deal.contact_name.split(" ")[0]?.toLowerCase() ?? "";
  // Names that suit anyone (Jordan, Sam, Kai) alternate by contact.
  const set = WOMEN.has(first) ? "women" : MEN.has(first) ? "men" : deal.contact_id % 2 ? "women" : "men";
  if (!WOMEN.has(first) && !MEN.has(first) && !["jordan", "sam", "kai"].includes(first)) return null;
  return `https://randomuser.me/api/portraits/${set}/${(deal.contact_id * 37) % 100}.jpg`;
}

function Avatar({ deal, name }: { deal: DealCard; name: string }) {
  const [failed, setFailed] = useState(false);
  const photo = demoPhoto(deal);
  if (photo && !failed) {
    return (
      // A plain img: these are tiny external demo photos, not worth the image optimizer.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={photo}
        alt=""
        width={28}
        height={28}
        loading="lazy"
        draggable={false}
        onError={() => setFailed(true)}
        className="size-7 shrink-0 rounded-full bg-[#ecebe6] object-cover ring-1 ring-black/5"
      />
    );
  }
  return (
    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[#ecebe6] text-[10px] font-medium text-muted" aria-hidden>
      {initials(name)}
    </span>
  );
}

function Card({ deal, won }: { deal: DealCard; won: boolean }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: deal.id });
  const name = deal.contact_name || deal.email;
  const followUp = !won && deal.days_in_stage >= FOLLOW_UP_DAYS;
  const days = deal.days_in_stage === 0 ? "today" : `${deal.days_in_stage}d`;

  return (
    <article
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined}
      className={`cursor-grab touch-none rounded-lg border bg-white p-3 transition-[border-color,box-shadow] duration-150 hover:border-[#d6d3cb] focus-visible:outline-2 focus-visible:outline-brand active:cursor-grabbing ${
        isDragging ? "relative z-10 border-[#d6d3cb] shadow-[0_8px_24px_rgba(0,0,0,0.08)]" : "border-line shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
      }`}
    >
      <div className="flex items-center gap-2">
        <Avatar deal={deal} name={name} />
        <Link
          href={`/contacts/${deal.contact_id}`}
          className="min-w-0 flex-1 truncate text-sm font-medium hover:underline"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {name}
        </Link>
        <span className="font-mono text-[13px] tabular-nums">{money(deal.value_cents)}</span>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 pl-9 text-xs">
        <span className="truncate text-muted">{deal.title}</span>
        <span
          className={`flex shrink-0 items-center gap-1.5 font-mono tabular-nums ${followUp ? "text-[#8a5d00]" : "text-muted"}`}
          title={followUp ? `In this stage for ${deal.days_in_stage} days: time to follow up` : `In this stage for ${days === "today" ? "less than a day" : `${deal.days_in_stage} days`}`}
        >
          {followUp && <span className="size-1.5 rounded-full bg-[#d4a017]" aria-hidden />}
          {days}
        </span>
      </div>
    </article>
  );
}
