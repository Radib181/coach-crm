export const money = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(cents / 100);

export const fullName = (c: { first_name: string; last_name: string; email: string }) =>
  `${c.first_name} ${c.last_name}`.trim() || c.email;

export function timeAgo(iso: string | Date) {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

const EVENT_LABELS: Record<string, string> = {
  "contact.created": "Contact created",
  "form.submitted": "Opted in on funnel",
  "tag.added": "Tag added",
  "tag.removed": "Tag removed",
  "note.added": "Note",
  "deal.created": "Deal opened",
  "deal.stage_changed": "Moved in pipeline",
  "call.booked": "Discovery call booked",
  "payment.received": "Payment received",
  "email.sent": "Email sent",
  "email.failed": "Email failed",
  "email.unsubscribed": "Unsubscribed",
  "email.resubscribed": "Resubscribed",
  "email.opened": "Opened email",
  "email.clicked": "Clicked a link",
  "sequence.enrolled": "Started sequence",
  "sequence.completed": "Finished sequence",
  "automation.started": "Automation ran",
};

export function describeEvent(type: string, p: Record<string, unknown> = {}) {
  const label = EVENT_LABELS[type] ?? type;
  const detail =
    (p.tag as string) ??
    (p.stage as string) ??
    (p.subject as string) ??
    (p.sequence as string) ??
    (p.automation as string) ??
    (p.url as string) ??
    (p.funnel as string) ??
    (p.source as string) ??
    (typeof p.amount_cents === "number" ? money(p.amount_cents) : undefined);
  return detail ? `${label} · ${detail}` : label;
}
