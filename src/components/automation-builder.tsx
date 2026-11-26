"use client";

import { useActionState, useId, useState } from "react";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { saveAutomationAction, type FormState } from "@/lib/actions";
import { ACTIONS, CONDITIONS, LIFECYCLES, TRIGGERS } from "@/lib/automation-types";
import { MERGE_TAGS } from "@/lib/email-render";

type Item = { type: string } & Record<string, unknown>;
type Options = { tags: string[]; stages: string[]; sequences: { id: number; name: string }[]; funnels: { slug: string; name: string }[] };
type Initial = { name: string; active: boolean; run_once: boolean; trigger: Item; conditions: Item[]; actions: Item[] };

export function AutomationBuilder({ id, initial, options }: { id: number; initial: Initial; options: Options }) {
  const [name, setName] = useState(initial.name);
  const [active, setActive] = useState(initial.active);
  const [runOnce, setRunOnce] = useState(initial.run_once);
  const [trigger, setTrigger] = useState<Item>(initial.trigger);
  const [conditions, setConditions] = useState<Item[]>(initial.conditions);
  const [actions, setActions] = useState<Item[]>(initial.actions);
  const [state, formAction, pending] = useActionState<FormState, FormData>(saveAutomationAction.bind(null, id), {});
  const tagListId = useId();

  const defaults = {
    trigger: (type: string): Item =>
      type === "stage_changed" ? { type, stage: options.stages.at(-2) ?? options.stages[0] ?? "" }
      : type === "tag_added" || type === "tag_removed" ? { type, tag: "" }
      : type === "form_submitted" ? { type, funnel: "" }
      : type === "contact_created" ? { type, source: "" }
      : { type },
    condition: (type: string): Item =>
      type === "lifecycle_is" ? { type, lifecycle: "lead" } : type === "subscribed" ? { type } : { type, tag: "" },
    action: (type: string): Item => {
      switch (type) {
        case "move_stage": return { type, stage: options.stages[0] ?? "" };
        case "set_lifecycle": return { type, lifecycle: "client" };
        case "start_sequence": return { type, sequence_id: options.sequences[0]?.id ?? 0 };
        case "send_email": return { type, subject: "", body: "Hi {{first_name}},\n\n" };
        case "notify": return { type, message: "" };
        case "webhook": return { type, url: "" };
        case "wait": return { type, hours: 24 };
        default: return { type, tag: "" };
      }
    },
  };

  const patch = (list: Item[], set: (l: Item[]) => void, i: number, p: Record<string, unknown>) =>
    set(list.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const move = (i: number, dir: -1 | 1) => {
    const next = [...actions];
    [next[i], next[i + dir]] = [next[i + dir], next[i]];
    setActions(next);
  };

  const config = JSON.stringify({ name, active, run_once: runOnce, trigger, conditions, actions });

  const tagInput = (value: unknown, onChange: (v: string) => void, label: string) => (
    <input list={tagListId} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} placeholder="tag name" aria-label={label} className="input" />
  );
  const select = (value: unknown, onChange: (v: string) => void, opts: { value: string | number; label: string }[], label: string) => (
    <select value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} aria-label={label} className="input">
      {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="config" value={config} />
      <datalist id={tagListId}>{options.tags.map((t) => <option key={t} value={t} />)}</datalist>

      <section className="card flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-56 flex-1">
          <label className="label" htmlFor="au-name">Name</label>
          <input id="au-name" value={name} onChange={(e) => setName(e.target.value)} className="input" />
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" checked={runOnce} onChange={(e) => setRunOnce(e.target.checked)} />
          Run once per contact
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm font-medium">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          On
        </label>
      </section>

      <Block label="When">
        <div className="grid gap-2 sm:grid-cols-2">
          {select(trigger.type, (v) => setTrigger(defaults.trigger(v)), Object.entries(TRIGGERS).map(([k, v]) => ({ value: k, label: v.label })), "Trigger")}
          {(trigger.type === "tag_added" || trigger.type === "tag_removed") && tagInput(trigger.tag, (tag) => setTrigger({ ...trigger, tag }), "Trigger tag")}
          {trigger.type === "stage_changed" && select(trigger.stage, (stage) => setTrigger({ ...trigger, stage }), options.stages.map((s) => ({ value: s, label: s })), "Stage")}
          {trigger.type === "form_submitted" &&
            select(trigger.funnel, (funnel) => setTrigger({ ...trigger, funnel }), [{ value: "", label: "Any funnel" }, ...options.funnels.map((f) => ({ value: f.slug, label: f.name }))], "Funnel")}
          {trigger.type === "contact_created" &&
            select(trigger.source, (source) => setTrigger({ ...trigger, source }), ["", "funnel", "manual", "import"].map((s) => ({ value: s, label: s ? `From ${s}` : "From anywhere" })), "Source")}
        </div>
      </Block>

      <Block label="Only if" hint={conditions.length ? "All of these must be true" : "Optional"}>
        <div className="space-y-2">
          {conditions.map((c, i) => (
            <div key={i} className="flex items-center gap-2">
              <div className="grid flex-1 gap-2 sm:grid-cols-2">
                {select(c.type, (v) => patch(conditions, setConditions, i, defaults.condition(v)), Object.entries(CONDITIONS).map(([k, v]) => ({ value: k, label: v })), `Condition ${i + 1}`)}
                {(c.type === "has_tag" || c.type === "not_has_tag") && tagInput(c.tag, (tag) => patch(conditions, setConditions, i, { tag }), `Condition ${i + 1} tag`)}
                {c.type === "lifecycle_is" && select(c.lifecycle, (lifecycle) => patch(conditions, setConditions, i, { lifecycle }), LIFECYCLES.map((l) => ({ value: l, label: l })), `Condition ${i + 1} lifecycle`)}
              </div>
              <IconButton label={`Remove condition ${i + 1}`} onClick={() => setConditions(conditions.filter((_, j) => j !== i))}><X className="size-4" /></IconButton>
            </div>
          ))}
          <button type="button" onClick={() => setConditions([...conditions, defaults.condition("has_tag")])} className="inline-flex items-center gap-1 text-sm text-brand hover:underline">
            <Plus className="size-4" aria-hidden /> Add condition
          </button>
        </div>
      </Block>

      <Block label="Then">
        <ol className="space-y-3">
          {actions.map((a, i) => (
            <li key={i} className={`rounded-lg border p-3 ${a.type === "wait" ? "border-dashed border-line bg-background" : "border-line bg-white"}`}>
              <div className="flex items-start gap-2">
                <span className="mt-2 grid size-6 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-medium text-brand">{i + 1}</span>
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="grid gap-2 sm:grid-cols-2">
                    {select(a.type, (v) => patch(actions, setActions, i, defaults.action(v)), Object.entries(ACTIONS).map(([k, v]) => ({ value: k, label: v })), `Action ${i + 1}`)}
                    {(a.type === "add_tag" || a.type === "remove_tag") && tagInput(a.tag, (tag) => patch(actions, setActions, i, { tag }), `Action ${i + 1} tag`)}
                    {a.type === "move_stage" && select(a.stage, (stage) => patch(actions, setActions, i, { stage }), options.stages.map((s) => ({ value: s, label: s })), `Action ${i + 1} stage`)}
                    {a.type === "set_lifecycle" && select(a.lifecycle, (lifecycle) => patch(actions, setActions, i, { lifecycle }), LIFECYCLES.map((l) => ({ value: l, label: l })), `Action ${i + 1} lifecycle`)}
                    {a.type === "start_sequence" &&
                      (options.sequences.length
                        ? select(a.sequence_id, (v) => patch(actions, setActions, i, { sequence_id: Number(v) }), options.sequences.map((s) => ({ value: s.id, label: s.name })), `Action ${i + 1} sequence`)
                        : <p className="text-sm text-danger">Create a sequence first.</p>)}
                    {a.type === "webhook" && (
                      <input value={String(a.url ?? "")} onChange={(e) => patch(actions, setActions, i, { url: e.target.value })} placeholder="https://hooks.zapier.com/…" aria-label={`Action ${i + 1} webhook URL`} className="input" />
                    )}
                    {a.type === "wait" && <WaitInput hours={Number(a.hours ?? 24)} onChange={(hours) => patch(actions, setActions, i, { hours })} label={`Action ${i + 1}`} />}
                  </div>
                  {a.type === "send_email" && (
                    <>
                      <input value={String(a.subject ?? "")} onChange={(e) => patch(actions, setActions, i, { subject: e.target.value })} placeholder="Subject" aria-label={`Action ${i + 1} subject`} className="input" />
                      <textarea value={String(a.body ?? "")} onChange={(e) => patch(actions, setActions, i, { body: e.target.value })} rows={5} aria-label={`Action ${i + 1} body`} className="input font-mono text-[13px]" />
                      <p className="text-xs text-muted">Goes out with your footer and unsubscribe link. Merge tags: {MERGE_TAGS.join(" ")}</p>
                    </>
                  )}
                  {a.type === "notify" && (
                    <>
                      <textarea value={String(a.message ?? "")} onChange={(e) => patch(actions, setActions, i, { message: e.target.value })} rows={2} placeholder="{{first_name}} is ready for a call" aria-label={`Action ${i + 1} message`} className="input" />
                      <p className="text-xs text-muted">Emailed to the alert address under Email → Sender details, with a link to the contact.</p>
                    </>
                  )}
                </div>
                <div className="flex shrink-0 flex-col">
                  <IconButton label={`Move action ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="size-4" /></IconButton>
                  <IconButton label={`Move action ${i + 1} down`} disabled={i === actions.length - 1} onClick={() => move(i, 1)}><ArrowDown className="size-4" /></IconButton>
                  <IconButton label={`Remove action ${i + 1}`} disabled={actions.length === 1} onClick={() => setActions(actions.filter((_, j) => j !== i))}><X className="size-4" /></IconButton>
                </div>
              </div>
            </li>
          ))}
        </ol>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => setActions([...actions, defaults.action("add_tag")])} className="btn-ghost"><Plus className="size-4" aria-hidden /> Add action</button>
          <button type="button" onClick={() => setActions([...actions, defaults.action("wait")])} className="btn-ghost"><Plus className="size-4" aria-hidden /> Add wait</button>
        </div>
      </Block>

      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : "Save automation"}</button>
        {state.error && <p className="text-sm text-danger" role="alert">{state.error}</p>}
        {state.message && <p className="text-sm text-brand" role="status">{state.message}</p>}
      </div>
    </form>
  );
}

function Block({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="card p-4">
      <h2 className="mb-3 flex items-baseline gap-2 font-medium">
        {label}
        {hint && <span className="text-xs font-normal text-muted">{hint}</span>}
      </h2>
      {children}
    </section>
  );
}

function IconButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label} className="rounded p-1.5 text-muted hover:bg-background hover:text-foreground disabled:opacity-30">
      {children}
    </button>
  );
}

function WaitInput({ hours, onChange, label }: { hours: number; onChange: (h: number) => void; label: string }) {
  const inDays = hours >= 24 && hours % 24 === 0;
  const [unit, setUnit] = useState<"hours" | "days">(inDays ? "days" : "hours");
  const shown = unit === "days" ? hours / 24 : hours;
  return (
    <div className="flex gap-2">
      <input type="number" min="0" step="any" value={shown} onChange={(e) => onChange(Number(e.target.value) * (unit === "days" ? 24 : 1))} aria-label={`${label} wait amount`} className="input w-24" />
      <select value={unit} onChange={(e) => setUnit(e.target.value as "hours" | "days")} aria-label={`${label} wait unit`} className="input w-28">
        <option value="hours">hours</option>
        <option value="days">days</option>
      </select>
    </div>
  );
}
