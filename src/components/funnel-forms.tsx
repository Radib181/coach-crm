"use client";

import { useActionState } from "react";
import { submitFunnelAction, updateFunnelAction, type FormState } from "@/lib/actions";
import type { Funnel } from "@/lib/data";

export function OptInForm({ slug, cta, thankYou, bookingUrl, utm }: {
  slug: string;
  cta: string;
  thankYou: string;
  bookingUrl: string;
  utm: Record<string, string>;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(submitFunnelAction.bind(null, slug), {});
  if (state.ok) {
    return (
      <div className="rounded-2xl bg-white p-6 text-center shadow-sm ring-1 ring-black/5" role="status">
        <p className="text-lg font-semibold">You&apos;re in!</p>
        <p className="mt-2 text-sm text-neutral-600">{thankYou}</p>
        {bookingUrl && (
          <a href={bookingUrl} className="mt-4 inline-block rounded-lg bg-[#2f5d50] px-4 py-2.5 text-sm font-medium text-white hover:opacity-90">
            Book a free discovery call
          </a>
        )}
      </div>
    );
  }
  return (
    <form action={action} className="space-y-3 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-black/5">
      <div>
        <label htmlFor="f-first" className="mb-1 block text-sm font-medium">First name</label>
        <input id="f-first" name="first_name" autoComplete="given-name" className="w-full rounded-lg border border-neutral-300 px-3 py-2.5 outline-none focus:border-[#2f5d50] focus:ring-2 focus:ring-[#2f5d50]/20" />
      </div>
      <div>
        <label htmlFor="f-email" className="mb-1 block text-sm font-medium">Email</label>
        <input id="f-email" name="email" type="email" required autoComplete="email" className="w-full rounded-lg border border-neutral-300 px-3 py-2.5 outline-none focus:border-[#2f5d50] focus:ring-2 focus:ring-[#2f5d50]/20" />
      </div>
      {/* Honeypot: hidden from people, tempting for bots. */}
      <div aria-hidden className="absolute -left-[9999px]">
        <input name="company_website" tabIndex={-1} autoComplete="off" />
      </div>
      {Object.entries(utm).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <label className="flex items-start gap-2 text-xs text-neutral-600">
        <input name="consent" type="checkbox" className="mt-0.5" required />
        Yes, email me the guide and occasional coaching tips. Unsubscribe anytime.
      </label>
      <button disabled={pending} className="w-full rounded-lg bg-[#2f5d50] px-4 py-3 font-medium text-white hover:opacity-90 disabled:opacity-60">
        {pending ? "Sending…" : cta}
      </button>
      {state.error && <p className="text-sm text-[#b4372f]" role="alert">{state.error}</p>}
    </form>
  );
}

const FIELDS: { name: keyof Funnel; label: string; textarea?: boolean; hint?: string }[] = [
  { name: "name", label: "Offer name (used in emails)" },
  { name: "headline", label: "Headline" },
  { name: "subheadline", label: "Subheadline", textarea: true },
  { name: "bullets", label: "Bullet points", textarea: true, hint: "One per line" },
  { name: "cta_label", label: "Button text" },
  { name: "tag", label: "Tag applied on opt-in" },
  { name: "thank_you", label: "Thank-you message", textarea: true },
  { name: "booking_url", label: "Booking link (Cal.com / Calendly)", hint: "Optional. Shown after opt-in and in the welcome email" },
];

export function FunnelEditor({ funnel }: { funnel: Funnel }) {
  const [state, action, pending] = useActionState(updateFunnelAction.bind(null, funnel.slug), {});
  return (
    <form action={action} className="space-y-3">
      {FIELDS.map((f) => (
        <div key={f.name}>
          <label className="label" htmlFor={`fe-${f.name}`}>{f.label}</label>
          {f.textarea ? (
            <textarea id={`fe-${f.name}`} name={f.name} defaultValue={String(funnel[f.name])} rows={f.name === "bullets" ? 4 : 2} className="input" />
          ) : (
            <input id={`fe-${f.name}`} name={f.name} defaultValue={String(funnel[f.name])} className="input" />
          )}
          {f.hint && <p className="mt-1 text-xs text-muted">{f.hint}</p>}
        </div>
      ))}
      <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : "Save & publish"}</button>
      {state.error && <p className="text-sm text-danger" role="alert">{state.error}</p>}
      {state.message && <p className="text-sm text-brand" role="status">{state.message}</p>}
    </form>
  );
}
