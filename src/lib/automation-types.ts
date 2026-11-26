import { z } from "zod";

// Shared by the rule builder (client) and the engine (server).

export const TRIGGERS = {
  tag_added: { label: "A tag is added", event: "tag.added" },
  tag_removed: { label: "A tag is removed", event: "tag.removed" },
  form_submitted: { label: "Someone opts in on a funnel", event: "form.submitted" },
  stage_changed: { label: "A deal moves to a pipeline stage", event: "deal.stage_changed" },
  email_clicked: { label: "A contact clicks a link in an email", event: "email.clicked" },
  contact_created: { label: "A new contact is created", event: "contact.created" },
} as const;

export const CONDITIONS = {
  has_tag: "Has tag",
  not_has_tag: "Does not have tag",
  lifecycle_is: "Lifecycle is",
  subscribed: "Is subscribed to email",
} as const;

export const ACTIONS = {
  add_tag: "Add tag",
  remove_tag: "Remove tag",
  move_stage: "Move deal to stage",
  set_lifecycle: "Set lifecycle",
  start_sequence: "Start email sequence",
  send_email: "Send an email",
  notify: "Notify me",
  webhook: "Send to webhook (Zapier, n8n…)",
  wait: "Wait",
} as const;

export const LIFECYCLES = ["lead", "client", "alumni"] as const;

const tag = z.string().trim().toLowerCase().min(1, "Choose a tag").max(60).transform((t) => t.replace(/\s+/g, "-"));

export const triggerSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("tag_added"), tag }),
  z.object({ type: z.literal("tag_removed"), tag }),
  z.object({ type: z.literal("form_submitted"), funnel: z.string().optional().default("") }),
  z.object({ type: z.literal("stage_changed"), stage: z.string().min(1, "Choose a stage") }),
  z.object({ type: z.literal("email_clicked") }),
  z.object({ type: z.literal("contact_created"), source: z.string().optional().default("") }),
]);

export const conditionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("has_tag"), tag }),
  z.object({ type: z.literal("not_has_tag"), tag }),
  z.object({ type: z.literal("lifecycle_is"), lifecycle: z.enum(LIFECYCLES) }),
  z.object({ type: z.literal("subscribed") }),
]);

export const actionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("add_tag"), tag }),
  z.object({ type: z.literal("remove_tag"), tag }),
  z.object({ type: z.literal("move_stage"), stage: z.string().min(1, "Choose a stage") }),
  z.object({ type: z.literal("set_lifecycle"), lifecycle: z.enum(LIFECYCLES) }),
  z.object({ type: z.literal("start_sequence"), sequence_id: z.coerce.number().int().positive("Choose a sequence") }),
  z.object({
    type: z.literal("send_email"),
    subject: z.string().trim().min(1, "Email needs a subject").max(200),
    body: z.string().trim().min(1, "Email needs a body").max(20000),
  }),
  z.object({ type: z.literal("notify"), message: z.string().trim().min(1, "Write the notification").max(1000) }),
  z.object({
    type: z.literal("webhook"),
    url: z.string().trim().url("Webhook needs a full URL").refine((u) => /^https:\/\/|^http:\/\/localhost[:/]/.test(u), "Webhook must use https"),
  }),
  z.object({ type: z.literal("wait"), hours: z.coerce.number().min(0.01, "Wait must be more than 0").max(24 * 365) }),
]);

export type Trigger = z.infer<typeof triggerSchema>;
export type Condition = z.infer<typeof conditionSchema>;
export type Action = z.infer<typeof actionSchema>;

// ---------- Flow (the drag-and-drop canvas) ----------
// An automation is a small graph: one trigger node, then condition ("If") and
// action nodes joined by edges. A condition has a "yes" and a "no" output;
// every other node has one "out" output, which may fan out to several nodes.

export type Handle = "out" | "yes" | "no";

const nodeBase = { id: z.string().min(1).max(40), x: z.number().finite(), y: z.number().finite() };

export const flowNodeSchema = z.discriminatedUnion("kind", [
  z.object({ ...nodeBase, kind: z.literal("trigger"), data: triggerSchema }),
  z.object({ ...nodeBase, kind: z.literal("condition"), data: conditionSchema }),
  z.object({ ...nodeBase, kind: z.literal("action"), data: actionSchema }),
]);

export const flowEdgeSchema = z.object({
  id: z.string().min(1).max(100),
  source: z.string().min(1),
  handle: z.enum(["out", "yes", "no"]),
  target: z.string().min(1),
});

export const flowSchema = z
  .object({ nodes: z.array(flowNodeSchema).max(60, "A flow can have up to 60 steps"), edges: z.array(flowEdgeSchema).max(150) })
  .superRefine((f, ctx) => {
    const fail = (message: string, node?: string) => ctx.addIssue({ code: "custom", message, path: node ? ["node", node] : [] });
    const triggers = f.nodes.filter((n) => n.kind === "trigger");
    if (triggers.length !== 1) return fail("A flow needs exactly one trigger");
    const ids = new Set<string>();
    for (const n of f.nodes) {
      if (ids.has(n.id)) return fail("Two steps share an id — reload and try again");
      ids.add(n.id);
    }
    const byId = new Map(f.nodes.map((n) => [n.id, n]));
    for (const e of f.edges) {
      const from = byId.get(e.source);
      const to = byId.get(e.target);
      if (!from || !to) return fail("A connection points to a step that no longer exists");
      if (to.kind === "trigger") return fail("Nothing can connect into the trigger", to.id);
      if ((from.kind === "condition") !== (e.handle !== "out")) return fail("Connect from the Yes or No dot", from.id);
    }
    if (hasCycle(f)) return fail("The flow loops back on itself — remove the connection that goes backwards");
    const reachable = reachableFrom(f, triggers[0].id);
    if (![...reachable].some((id) => byId.get(id)?.kind === "action")) {
      return fail("Connect at least one action to the trigger", triggers[0].id);
    }
  });

export const automationSchema = z.object({
  name: z.string().trim().min(1, "Give it a name").max(120),
  active: z.boolean(),
  run_once: z.boolean(),
  flow: flowSchema,
});

export type Flow = z.infer<typeof flowSchema>;
export type FlowNode = z.infer<typeof flowNodeSchema>;
export type FlowEdge = z.infer<typeof flowEdgeSchema>;

export function nextNodes(f: Pick<Flow, "edges">, id: string, handle: Handle) {
  return f.edges.filter((e) => e.source === id && e.handle === handle).map((e) => e.target);
}

export function reachableFrom(f: Pick<Flow, "edges">, start: string) {
  const seen = new Set<string>([start]);
  const stack = [start];
  while (stack.length) {
    const id = stack.pop()!;
    for (const e of f.edges) {
      if (e.source === id && !seen.has(e.target)) {
        seen.add(e.target);
        stack.push(e.target);
      }
    }
  }
  return seen;
}

/** Would adding source → target create a loop? (true if target already reaches source) */
export function wouldLoop(f: Pick<Flow, "edges">, source: string, target: string) {
  return source === target || reachableFrom(f, target).has(source);
}

function hasCycle(f: Flow) {
  const state = new Map<string, 1 | 2>(); // 1 = visiting, 2 = done
  const visit = (id: string): boolean => {
    if (state.get(id) === 1) return true;
    if (state.get(id) === 2) return false;
    state.set(id, 1);
    for (const e of f.edges) if (e.source === id && visit(e.target)) return true;
    state.set(id, 2);
    return false;
  };
  return f.nodes.some((n) => visit(n.id));
}

/**
 * Automations saved before the canvas existed are a straight line:
 * trigger → conditions (each "yes") → actions. Node ids a0, a1… match the old
 * step numbers, so runs that were waiting under the old format resume correctly.
 */
export function linearToFlow(trigger: Trigger, conditions: Condition[], actions: Action[]): Flow {
  const nodes: FlowNode[] = [
    { id: "t", kind: "trigger", x: 0, y: 0, data: trigger },
    ...conditions.map((c, i): FlowNode => ({ id: `c${i}`, kind: "condition", x: 0, y: 0, data: c })),
    ...actions.map((a, i): FlowNode => ({ id: `a${i}`, kind: "action", x: 0, y: 0, data: a })),
  ];
  nodes.forEach((n, i) => { n.x = i * 320; });
  const edges: FlowEdge[] = nodes.slice(1).map((n, i) => {
    const prev = nodes[i];
    return { id: `e-${prev.id}-${n.id}`, source: prev.id, handle: prev.kind === "condition" ? "yes" : "out", target: n.id };
  });
  return { nodes, edges };
}

/** Action steps in the order a contact meets them — used for the summary chips. */
export function flowActions(f: Flow): Action[] {
  const trigger = f.nodes.find((n) => n.kind === "trigger");
  if (!trigger) return [];
  const byId = new Map(f.nodes.map((n) => [n.id, n]));
  const out: Action[] = [];
  const seen = new Set<string>();
  const queue = [trigger.id];
  while (queue.length) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const n = byId.get(id);
    if (n?.kind === "action") out.push(n.data);
    queue.push(...f.edges.filter((e) => e.source === id).map((e) => e.target));
  }
  return out;
}

export function describeCondition(c: Condition) {
  switch (c.type) {
    case "has_tag": return c.tag ? `Has tag "${c.tag}"?` : "Has tag …?";
    case "not_has_tag": return c.tag ? `Doesn't have tag "${c.tag}"?` : "Doesn't have tag …?";
    case "lifecycle_is": return `Lifecycle is ${c.lifecycle}?`;
    case "subscribed": return "Subscribed to email?";
  }
}

/** Plain-English one-liner used in lists and the timeline. */
export function describeTrigger(t: Trigger) {
  switch (t.type) {
    case "tag_added": return `When tag "${t.tag}" is added`;
    case "tag_removed": return `When tag "${t.tag}" is removed`;
    case "form_submitted": return t.funnel ? `When someone opts in on /f/${t.funnel}` : "When someone opts in on any funnel";
    case "stage_changed": return `When a deal moves to ${t.stage}`;
    case "email_clicked": return "When a contact clicks an email link";
    case "contact_created": return t.source ? `When a contact is created from ${t.source}` : "When any contact is created";
  }
}

export function describeAction(a: Action) {
  switch (a.type) {
    case "add_tag": return `Add tag "${a.tag}"`;
    case "remove_tag": return `Remove tag "${a.tag}"`;
    case "move_stage": return `Move deal to ${a.stage}`;
    case "set_lifecycle": return `Set lifecycle to ${a.lifecycle}`;
    case "start_sequence": return "Start email sequence";
    case "send_email": return `Send email "${a.subject}"`;
    case "notify": return "Notify me";
    case "webhook": return "Send to webhook";
    case "wait": return a.hours >= 24 && a.hours % 24 === 0 ? `Wait ${a.hours / 24} day${a.hours === 24 ? "" : "s"}` : `Wait ${a.hours} hour${a.hours === 1 ? "" : "s"}`;
  }
}
