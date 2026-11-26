"use client";

import { createContext, useActionState, useContext, useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  applyEdgeChanges,
  applyNodeChanges,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Bell, Check, Clock, Columns3, GitBranch, GripVertical, ListOrdered, Mail, Tag, TagX, Trash2, UserRoundCheck, Webhook, X, Zap,
  type LucideIcon,
} from "lucide-react";
import { saveAutomationAction, type FlowSaveState } from "@/lib/actions";
import {
  ACTIONS, CONDITIONS, LIFECYCLES, TRIGGERS, describeAction, describeCondition, describeTrigger, wouldLoop,
  type Action, type Condition, type Flow, type Handle as HandleId, type Trigger,
} from "@/lib/automation-types";
import type { FlowRun, NodeStats } from "@/lib/data";
import { MERGE_TAGS } from "@/lib/email-render";
import { timeAgo } from "@/lib/format";

type Kind = "trigger" | "condition" | "action";
type Item = { type: string } & Record<string, unknown>;
type StepData = { kind: Kind; config: Item };
type StepNode = Node<StepData, Kind>;
type Options = { tags: string[]; stages: string[]; sequences: { id: number; name: string }[]; funnels: { slug: string; name: string }[] };
type Initial = { name: string; active: boolean; run_once: boolean; flow: Flow };

const NODE_W = 248;

// ---------- Look of each step ----------

const TONES = {
  trigger: { box: "bg-brand-soft text-brand", label: "Trigger" },
  condition: { box: "bg-[#efeafb] text-[#5b44a8]", label: "If / else" },
  action: { box: "bg-[#e8f0fb] text-[#2a6ab8]", label: "Action" },
  wait: { box: "bg-[#fbf3e0] text-[#8a5d00]", label: "Wait" },
};

const ACTION_ICONS: Record<string, LucideIcon> = {
  add_tag: Tag, remove_tag: TagX, move_stage: Columns3, set_lifecycle: UserRoundCheck, start_sequence: ListOrdered,
  send_email: Mail, notify: Bell, webhook: Webhook, wait: Clock,
};

function stepLook(kind: Kind, config: Item, options: Options) {
  if (kind === "trigger") return { ...TONES.trigger, icon: Zap, text: describeTrigger(config as Trigger) };
  if (kind === "condition") return { ...TONES.condition, icon: GitBranch, text: describeCondition(config as Condition) };
  const a = config as Action;
  const tone = a.type === "wait" ? TONES.wait : TONES.action;
  let text = describeAction(a);
  if (a.type === "start_sequence") text = `Start "${options.sequences.find((s) => s.id === Number(a.sequence_id))?.name ?? "…"}"`;
  if (a.type === "notify" && a.message) text = `Notify me: ${a.message}`;
  if (a.type === "webhook" && a.url) text = `Webhook → ${a.url.replace(/^https?:\/\//, "")}`;
  return { ...tone, icon: ACTION_ICONS[a.type] ?? Zap, text };
}

// What the canvas overlays on each step: counts, the highlighted run, a save error.
const Overlay = createContext<{ stats: NodeStats; lit: Set<string>; errorId?: string; options: Options }>({
  stats: {}, lit: new Set(), options: { tags: [], stages: [], sequences: [], funnels: [] },
});

function StepCard({ id, data, selected }: NodeProps<StepNode>) {
  const { stats, lit, errorId, options } = useContext(Overlay);
  const look = stepLook(data.kind, data.config, options);
  const Icon = look.icon;
  const s = stats[id];
  const ring = errorId === id ? "ring-2 ring-danger" : selected ? "ring-2 ring-brand" : "";
  const handleCls = "!size-3.5 !border-2 !border-white !bg-[#8a877f]";

  return (
    <div style={{ width: NODE_W }} className={`rounded-xl border bg-white shadow-sm ${lit.has(id) ? "border-brand" : "border-line"} ${ring}`}>
      {data.kind !== "trigger" && <Handle type="target" position={Position.Left} className={handleCls} />}
      <div className="flex items-start gap-2.5 p-3">
        <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${look.box}`}>
          <Icon className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-xs text-muted">{look.label}</div>
          <div className="line-clamp-2 text-sm font-medium leading-snug">{look.text}</div>
        </div>
      </div>

      {data.kind === "condition" ? (
        <div className="border-t border-line text-xs">
          {(["yes", "no"] as const).map((h) => (
            <div key={h} className="relative flex items-center justify-between px-3 py-1.5">
              <span className="text-muted">{s ? `${s[h]} contact${s[h] === 1 ? "" : "s"}` : ""}</span>
              <span className={`font-medium ${h === "yes" ? "text-brand" : "text-danger"}`}>{h === "yes" ? "Yes" : "No"}</span>
              <Handle id={h} type="source" position={Position.Right} className={handleCls} />
            </div>
          ))}
        </div>
      ) : (
        <>
          {s && (
            <div className="flex justify-between border-t border-line px-3 py-1.5 text-xs text-muted">
              <span>{s.n} contact{s.n === 1 ? "" : "s"} · 30 days</span>
              {s.failed > 0 && <span className="text-danger">{s.failed} failed</span>}
            </div>
          )}
          <Handle id="out" type="source" position={Position.Right} className={handleCls} />
        </>
      )}
    </div>
  );
}

const nodeTypes = { trigger: StepCard, condition: StepCard, action: StepCard };

// ---------- Defaults when a step is added or its type changes ----------

function defaultConfig(kind: Kind, type: string, o: Options): Item {
  if (kind === "trigger") {
    if (type === "stage_changed") return { type, stage: o.stages.at(-2) ?? o.stages[0] ?? "" };
    if (type === "tag_added" || type === "tag_removed") return { type, tag: "" };
    if (type === "form_submitted") return { type, funnel: "" };
    if (type === "contact_created") return { type, source: "" };
    return { type };
  }
  if (kind === "condition") return type === "lifecycle_is" ? { type, lifecycle: "lead" } : type === "subscribed" ? { type } : { type, tag: "" };
  switch (type) {
    case "move_stage": return { type, stage: o.stages[0] ?? "" };
    case "set_lifecycle": return { type, lifecycle: "client" };
    case "start_sequence": return { type, sequence_id: o.sequences[0]?.id ?? 0 };
    case "send_email": return { type, subject: "", body: "Hi {{first_name}},\n\n" };
    case "notify": return { type, message: "" };
    case "webhook": return { type, url: "" };
    case "wait": return { type, hours: 24 };
    default: return { type, tag: "" };
  }
}

const PALETTE: { group: string; items: { kind: Kind; type: string; label: string }[] }[] = [
  { group: "Logic", items: [{ kind: "condition", type: "has_tag", label: "If / else" }, { kind: "action", type: "wait", label: "Wait" }] },
  {
    group: "Actions",
    items: Object.entries(ACTIONS).filter(([k]) => k !== "wait").map(([type, label]) => ({ kind: "action" as const, type, label: label.replace(" (Zapier, n8n…)", "") })),
  },
];

const DRAG_TYPE = "application/x-coachcrm-step";
const newId = () => `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// ---------- Converting between the saved flow and the canvas ----------

const toCanvasNodes = (f: Flow): StepNode[] =>
  f.nodes.map((n) => ({ id: n.id, type: n.kind, position: { x: n.x, y: n.y }, deletable: n.kind !== "trigger", data: { kind: n.kind, config: n.data as Item } }));
const toCanvasEdges = (f: Flow): Edge[] => f.edges.map((e) => ({ id: e.id, source: e.source, sourceHandle: e.handle, target: e.target }));

function toFlow(nodes: StepNode[], edges: Edge[]) {
  return {
    nodes: nodes.map((n) => ({ id: n.id, kind: n.data.kind, x: Math.round(n.position.x), y: Math.round(n.position.y), data: n.data.config })),
    edges: edges.map((e) => ({ id: e.id, source: e.source, handle: (e.sourceHandle ?? "out") as HandleId, target: e.target })),
  };
}

/** JSON with sorted keys, so "has this changed since the last save?" ignores key order. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v);
}

// ---------- The builder ----------

export function FlowBuilder(props: { id: number; initial: Initial; options: Options; runs: FlowRun[]; stats: NodeStats }) {
  return (
    <ReactFlowProvider>
      <Builder {...props} />
    </ReactFlowProvider>
  );
}

function Builder({ id, initial, options, runs, stats }: { id: number; initial: Initial; options: Options; runs: FlowRun[]; stats: NodeStats }) {
  const router = useRouter();
  const { screenToFlowPosition, setCenter, getZoom } = useReactFlow();
  const [name, setName] = useState(initial.name);
  const [active, setActive] = useState(initial.active);
  const [runOnce, setRunOnce] = useState(initial.run_once);
  const [nodes, setNodes] = useState<StepNode[]>(() => toCanvasNodes(initial.flow));
  const [edges, setEdges] = useState<Edge[]>(() => toCanvasEdges(initial.flow));
  const [pickedRun, setPickedRun] = useState<number | null>(null);
  const [live, setLive] = useState(true);
  const [state, formAction, pending] = useActionState<FlowSaveState, FormData>(saveAutomationAction.bind(null, id), {});
  const tagListId = useId();
  // Open on the start of the flow at a readable size; long flows pan to the right.
  const [firstView] = useState(() => {
    const left = Math.min(...initial.flow.nodes.map((n) => n.x));
    const ids = initial.flow.nodes.filter((n) => n.x < left + 1150).map((n) => ({ id: n.id }));
    return { nodes: ids, padding: 0.15, maxZoom: 1, minZoom: 0.5 };
  });

  // Live view: re-read runs and counts every few seconds, so a funnel opt-in
  // shows up on the canvas moments after it happens. Your edits stay put.
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 5000);
    return () => clearInterval(t);
  }, [live, router]);

  const flow = toFlow(nodes, edges);
  const config = JSON.stringify({ name, active, run_once: runOnce, flow });
  // `initial` is re-read from the server after each save, so this is "differs from what's saved".
  const savedConfig = stable({ name: initial.name, active: initial.active, run_once: initial.run_once, flow: toFlow(toCanvasNodes(initial.flow), toCanvasEdges(initial.flow)) });
  const dirty = stable(JSON.parse(config)) !== savedConfig;

  const selected = nodes.find((n) => n.selected);

  // The run shown on the canvas: the one you picked, else the latest.
  const run = runs.find((r) => r.id === pickedRun) ?? runs[0];
  const lit = new Set((run?.log ?? []).map((l) => l.node ?? `a${l.step}`));
  const branchTaken = new Map((run?.log ?? []).filter((l) => l.kind === "condition").map((l) => [l.node, l.note]));
  const shownEdges = edges.map((e) => {
    const on = lit.has(e.source) && lit.has(e.target) && (!branchTaken.has(e.source) || branchTaken.get(e.source) === e.sourceHandle);
    return on ? { ...e, animated: true, style: { stroke: "var(--brand)", strokeWidth: 2.5 } } : e;
  });

  const onNodesChange = (changes: NodeChange<StepNode>[]) => setNodes((ns) => applyNodeChanges(changes, ns));
  const onEdgesChange = (changes: EdgeChange[]) => setEdges((es) => applyEdgeChanges(changes, es));

  const canConnect = (c: Connection | Edge) =>
    !!c.source && !!c.target &&
    !edges.some((e) => e.source === c.source && e.target === c.target && (e.sourceHandle ?? "out") === (c.sourceHandle ?? "out")) &&
    !wouldLoop({ edges: flow.edges }, c.source, c.target);

  const connect = (c: Connection) => {
    if (!canConnect(c)) return;
    const handle = c.sourceHandle ?? "out";
    setEdges((es) => [...es, { id: `e-${c.source}-${handle}-${c.target}`, source: c.source, sourceHandle: handle, target: c.target }]);
  };

  const patchConfig = (nodeId: string, config: Item) =>
    setNodes((ns) => ns.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, config } } : n)));

  /** Add a step: at the drop point, or to the right of the selected step (and connected to it). */
  const addStep = (kind: Kind, type: string, at?: { x: number; y: number }) => {
    const nid = newId();
    let position = at;
    let link: Edge | null = null;
    if (!position) {
      const from = selected ?? nodes.reduce<StepNode | undefined>((best, n) => (!best || n.position.x > best.position.x ? n : best), undefined);
      if (from) {
        const handle = from.data.kind === "condition" ? (edges.some((e) => e.source === from.id && e.sourceHandle === "yes") ? "no" : "yes") : "out";
        const siblings = edges.filter((e) => e.source === from.id).length;
        position = { x: from.position.x + NODE_W + 72, y: from.position.y + siblings * 130 };
        link = { id: `e-${from.id}-${handle}-${nid}`, source: from.id, sourceHandle: handle, target: nid };
      } else position = { x: 0, y: 0 };
    }
    const node: StepNode = { id: nid, type: kind, position, selected: true, data: { kind, config: defaultConfig(kind, type, options) } };
    setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), node]);
    if (link) setEdges((es) => [...es, link]);
    // Added by click, it may land off-screen: bring it into view.
    if (!at) void setCenter(position.x + NODE_W / 2, position.y + 40, { zoom: Math.max(getZoom(), 0.6), duration: 300 });
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const raw = e.dataTransfer.getData(DRAG_TYPE);
    if (!raw) return;
    const { kind, type } = JSON.parse(raw) as { kind: Kind; type: string };
    const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
    addStep(kind, type, { x: p.x - NODE_W / 2, y: p.y - 30 });
  };

  const removeStep = (nodeId: string) => {
    setNodes((ns) => ns.filter((n) => n.id !== nodeId));
    setEdges((es) => es.filter((e) => e.source !== nodeId && e.target !== nodeId));
  };

  const unconnected = nodes.filter((n) => n.data.kind !== "trigger" && !edges.some((e) => e.target === n.id)).length;

  return (
    <Overlay.Provider value={{ stats, lit, errorId: state.error ? state.nodeId : undefined, options }}>
      <datalist id={tagListId}>{options.tags.map((t) => <option key={t} value={t} />)}</datalist>

      {/* Name, switches and save */}
      <form action={formAction} className="card mb-3 flex flex-wrap items-center gap-3 p-3">
        <input type="hidden" name="config" value={config} />
        <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Automation name" className="input min-w-48 flex-1 font-medium" />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={runOnce} onChange={(e) => setRunOnce(e.target.checked)} />
          Once per contact
        </label>
        <button
          type="button"
          role="switch"
          aria-checked={active}
          onClick={() => setActive(!active)}
          className="flex items-center gap-2 text-sm font-medium"
        >
          <span className={`relative h-6 w-11 rounded-full transition-colors ${active ? "bg-brand" : "bg-line"}`}>
            <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${active ? "left-[22px]" : "left-0.5"}`} />
          </span>
          {active ? "On" : "Off"}
        </button>
        <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
        <span className="text-sm" role="status">
          {state.error ? <span className="text-danger">{state.error}</span>
            : dirty ? <span className="text-muted">Unsaved changes</span>
            : state.message ? <span className="text-brand">{state.message}</span> : null}
        </span>
      </form>

      {/* Steps to drag in */}
      <div className="card mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 p-3">
        {PALETTE.map((g) => (
          <div key={g.group} className="flex flex-wrap items-center gap-1.5">
            <h2 className="mr-1 text-xs text-muted">{g.group}</h2>
            {g.items.map((it) => {
              const look = stepLook(it.kind, defaultConfig(it.kind, it.type, options), options);
              const Icon = look.icon;
              return (
                <button
                  key={it.type}
                  type="button"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ kind: it.kind, type: it.type }));
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onClick={() => addStep(it.kind, it.type)}
                  title="Drag onto the canvas, or click to add after the selected step"
                  className="flex cursor-grab items-center gap-1.5 rounded-lg border border-line bg-white py-1 pl-1 pr-1.5 text-sm hover:border-brand active:cursor-grabbing"
                >
                  <span className={`grid size-6 shrink-0 place-items-center rounded-md ${look.box}`}><Icon className="size-3.5" aria-hidden /></span>
                  {it.label}
                  <GripVertical className="size-3.5 text-muted" aria-hidden />
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_300px]">
        {/* Canvas */}
        <div className="card relative h-[72vh] min-h-[520px] overflow-hidden" onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; }} onDrop={onDrop}>
          <ReactFlow<StepNode>
            nodes={nodes}
            edges={shownEdges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={connect}
            isValidConnection={canConnect}
            defaultEdgeOptions={{ markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 }, style: { strokeWidth: 1.75 } }}
            deleteKeyCode={["Backspace", "Delete"]}
            fitView
            fitViewOptions={firstView}
            minZoom={0.25}
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} />
            <Controls showInteractive={false} />
          </ReactFlow>
          <p className="pointer-events-none absolute left-3 top-3 rounded-lg border border-line bg-white/90 px-2.5 py-1 text-xs text-muted shadow-sm">
            {unconnected > 0
              ? unconnected === 1 ? "1 step isn't connected yet, so it won't run" : `${unconnected} steps aren't connected yet, so they won't run`
              : "Drag from a step's right dot to another step to connect. Select a line and press Delete to remove it."}
          </p>
        </div>

        {/* Selected step's settings, or the runs */}
        <aside className="card h-fit max-h-[72vh] overflow-auto p-4">
          {selected ? (
            <StepEditor
              key={selected.id}
              node={selected}
              options={options}
              tagListId={tagListId}
              onChange={(c) => patchConfig(selected.id, c)}
              onRemove={() => removeStep(selected.id)}
            />
          ) : (
            <RunsPanel runs={runs} shown={run?.id} onPick={setPickedRun} live={live} onLive={setLive} />
          )}
        </aside>
      </div>
    </Overlay.Provider>
  );
}

// ---------- Right panel: runs ----------

const STATUS_STYLE: Record<string, string> = {
  completed: "text-brand", waiting: "text-[#8a5d00]", running: "text-muted", failed: "text-danger", stopped: "text-muted", skipped: "text-muted",
};

function RunsPanel({ runs, shown, onPick, live, onLive }: { runs: FlowRun[]; shown?: number; onPick: (id: number) => void; live: boolean; onLive: (v: boolean) => void }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <h2 className="font-medium">Contacts in this flow</h2>
        <label className="flex items-center gap-1.5 text-xs text-muted">
          <input type="checkbox" checked={live} onChange={(e) => onLive(e.target.checked)} />
          Live
          {live && <span className="size-1.5 rounded-full bg-brand" aria-hidden />}
        </label>
      </div>
      <p className="mb-3 text-xs text-muted">Pick one to light up the path they took. Click a step to edit it.</p>
      <ul className="space-y-1">
        {runs.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              onClick={() => onPick(r.id)}
              className={`w-full rounded-lg px-2.5 py-2 text-left text-sm ${r.id === shown ? "bg-brand-soft" : "hover:bg-background"}`}
            >
              <span className="flex items-baseline justify-between gap-2">
                <span className="truncate font-medium">{r.name || r.email}</span>
                <span className={`shrink-0 text-xs capitalize ${STATUS_STYLE[r.status] ?? ""}`}>{r.status === "skipped" ? "didn't match" : r.status}</span>
              </span>
              {/* Times depend on the clock and timezone, which differ between server and browser. */}
              <span className="text-xs text-muted" suppressHydrationWarning>
                {timeAgo(r.created_at)}
                {r.status === "waiting" && r.next_run_at && ` · resumes ${new Date(r.next_run_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`}
              </span>
              {r.id === shown && (
                <ol className="mt-2 space-y-1 border-l border-line pl-3">
                  {r.log.map((l, i) => (
                    <li key={i} className="flex gap-1.5 text-xs">
                      {l.action === "wait" ? <Clock className="mt-0.5 size-3 shrink-0 text-muted" aria-hidden />
                        : l.ok ? <Check className="mt-0.5 size-3 shrink-0 text-brand" aria-hidden />
                        : <X className="mt-0.5 size-3 shrink-0 text-danger" aria-hidden />}
                      <span>
                        <span className="text-muted">
                          {l.kind === "trigger" ? "Trigger" : l.kind === "condition" ? CONDITIONS[l.action as keyof typeof CONDITIONS] ?? "If" : ACTIONS[l.action as keyof typeof ACTIONS] ?? l.action}:
                        </span>{" "}
                        {l.note}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </button>
          </li>
        ))}
        {runs.length === 0 && (
          <li className="text-sm text-muted">Nobody yet. When the trigger happens, the contact appears here and their path lights up on the canvas.</li>
        )}
      </ul>
    </div>
  );
}

// ---------- Right panel: edit a step ----------

function StepEditor({ node, options, tagListId, onChange, onRemove }: {
  node: StepNode; options: Options; tagListId: string; onChange: (c: Item) => void; onRemove: () => void;
}) {
  const { kind, config: c } = node.data;
  const set = (p: Record<string, unknown>) => onChange({ ...c, ...p });
  const look = stepLook(kind, c, options);

  const select = (value: unknown, on: (v: string) => void, opts: { value: string | number; label: string }[], label: string) => (
    <label className="block">
      <span className="label">{label}</span>
      <select value={String(value ?? "")} onChange={(e) => on(e.target.value)} className="input">
        {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
  const tagInput = (label = "Tag") => (
    <label className="block">
      <span className="label">{label}</span>
      <input list={tagListId} value={String(c.tag ?? "")} onChange={(e) => set({ tag: e.target.value })} placeholder="tag name" className="input" />
    </label>
  );
  const typeOptions =
    kind === "trigger" ? Object.entries(TRIGGERS).map(([k, v]) => ({ value: k, label: v.label }))
    : kind === "condition" ? Object.entries(CONDITIONS).map(([k, v]) => ({ value: k, label: v }))
    : Object.entries(ACTIONS).map(([k, v]) => ({ value: k, label: v }));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-medium">
          <span className={`grid size-7 place-items-center rounded-lg ${look.box}`}><look.icon className="size-4" aria-hidden /></span>
          {look.label}
        </h2>
        {kind !== "trigger" && (
          <button type="button" onClick={onRemove} className="rounded p-1.5 text-muted hover:bg-background hover:text-danger" aria-label="Delete this step" title="Delete this step">
            <Trash2 className="size-4" />
          </button>
        )}
      </div>

      {select(c.type, (t) => onChange(defaultConfig(kind, t, options)), typeOptions, kind === "trigger" ? "Start when" : kind === "condition" ? "Check" : "Do this")}

      {kind === "trigger" && (
        <>
          {(c.type === "tag_added" || c.type === "tag_removed") && tagInput()}
          {c.type === "stage_changed" && select(c.stage, (stage) => set({ stage }), options.stages.map((s) => ({ value: s, label: s })), "Stage")}
          {c.type === "form_submitted" && select(c.funnel, (funnel) => set({ funnel }), [{ value: "", label: "Any funnel" }, ...options.funnels.map((f) => ({ value: f.slug, label: f.name }))], "Funnel")}
          {c.type === "contact_created" && select(c.source, (source) => set({ source }), ["", "funnel", "manual", "import"].map((s) => ({ value: s, label: s ? `From ${s}` : "From anywhere" })), "Source")}
        </>
      )}

      {kind === "condition" && (
        <>
          {(c.type === "has_tag" || c.type === "not_has_tag") && tagInput()}
          {c.type === "lifecycle_is" && select(c.lifecycle, (lifecycle) => set({ lifecycle }), LIFECYCLES.map((l) => ({ value: l, label: l })), "Lifecycle")}
          <p className="text-xs text-muted">Contacts who match follow the Yes line; everyone else follows No.</p>
        </>
      )}

      {kind === "action" && (
        <>
          {(c.type === "add_tag" || c.type === "remove_tag") && tagInput()}
          {c.type === "move_stage" && select(c.stage, (stage) => set({ stage }), options.stages.map((s) => ({ value: s, label: s })), "Stage")}
          {c.type === "set_lifecycle" && select(c.lifecycle, (lifecycle) => set({ lifecycle }), LIFECYCLES.map((l) => ({ value: l, label: l })), "Lifecycle")}
          {c.type === "start_sequence" &&
            (options.sequences.length
              ? select(c.sequence_id, (v) => set({ sequence_id: Number(v) }), options.sequences.map((s) => ({ value: s.id, label: s.name })), "Sequence")
              : <p className="text-sm text-danger">Create a sequence first.</p>)}
          {c.type === "webhook" && (
            <label className="block">
              <span className="label">Webhook URL</span>
              <input value={String(c.url ?? "")} onChange={(e) => set({ url: e.target.value })} placeholder="https://hooks.zapier.com/…" className="input" />
            </label>
          )}
          {c.type === "wait" && <WaitInput hours={Number(c.hours ?? 24)} onChange={(hours) => set({ hours })} />}
          {c.type === "send_email" && (
            <>
              <label className="block">
                <span className="label">Subject</span>
                <input value={String(c.subject ?? "")} onChange={(e) => set({ subject: e.target.value })} className="input" />
              </label>
              <label className="block">
                <span className="label">Body</span>
                <textarea value={String(c.body ?? "")} onChange={(e) => set({ body: e.target.value })} rows={8} className="input font-mono text-[13px]" />
              </label>
              <p className="text-xs text-muted">Goes out with your footer and unsubscribe link. Merge tags: {MERGE_TAGS.join(" ")}</p>
            </>
          )}
          {c.type === "notify" && (
            <>
              <label className="block">
                <span className="label">Message</span>
                <textarea value={String(c.message ?? "")} onChange={(e) => set({ message: e.target.value })} rows={3} placeholder="{{first_name}} is ready for a call" className="input" />
              </label>
              <p className="text-xs text-muted">Emailed to the alert address under Email → Sender details, with a link to the contact.</p>
            </>
          )}
        </>
      )}
    </div>
  );
}

function WaitInput({ hours, onChange }: { hours: number; onChange: (h: number) => void }) {
  const [unit, setUnit] = useState<"hours" | "days">(hours >= 24 && hours % 24 === 0 ? "days" : "hours");
  const shown = unit === "days" ? hours / 24 : hours;
  return (
    <div>
      <span className="label">Wait for</span>
      <div className="flex gap-2">
        <input type="number" min="0" step="any" value={shown} onChange={(e) => onChange(Number(e.target.value) * (unit === "days" ? 24 : 1))} aria-label="Wait amount" className="input w-24" />
        <select value={unit} onChange={(e) => setUnit(e.target.value as "hours" | "days")} aria-label="Wait unit" className="input w-28">
          <option value="hours">hours</option>
          <option value="days">days</option>
        </select>
      </div>
    </div>
  );
}
