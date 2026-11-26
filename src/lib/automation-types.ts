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

export const automationSchema = z.object({
  name: z.string().trim().min(1, "Give it a name").max(120),
  active: z.boolean(),
  run_once: z.boolean(),
  trigger: triggerSchema,
  conditions: z.array(conditionSchema).max(10),
  actions: z.array(actionSchema).min(1, "Add at least one action").max(20),
});

export type Trigger = z.infer<typeof triggerSchema>;
export type Condition = z.infer<typeof conditionSchema>;
export type Action = z.infer<typeof actionSchema>;
export type AutomationConfig = z.infer<typeof automationSchema>;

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
