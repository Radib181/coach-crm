"use client";

import { useActionState, useState, useTransition } from "react";
import {
  saveEmailSettingsAction,
  saveStepAction,
  sendBroadcastAction,
  sendTestEmailAction,
  updateSequenceAction,
  type FormState,
} from "@/lib/actions";
import { bodyToHtml, merge, MERGE_TAGS, wrapHtml } from "@/lib/email-render";

function Status({ state }: { state: FormState }) {
  if (state.error) return <p className="text-sm text-danger" role="alert">{state.error}</p>;
  if (state.message) return <p className="text-sm text-brand" role="status">{state.message}</p>;
  return null;
}

const SAMPLE = { first_name: "Alex", last_name: "Sample", email: "alex@example.com" };

export function EmailPreview({ subject, body, businessName, address }: { subject: string; body: string; businessName: string; address: string }) {
  const html = wrapHtml(bodyToHtml(merge(body || "Your email preview appears here.", SAMPLE)), {
    businessName,
    address,
    unsubscribeUrl: "#",
  });
  return (
    <div className="card overflow-hidden">
      <div className="border-b border-line px-4 py-2 text-xs text-muted">
        Preview as Alex · <span className="font-medium text-foreground">{merge(subject || "(no subject)", SAMPLE)}</span>
      </div>
      <iframe title="Email preview" srcDoc={html} sandbox="allow-same-origin" className="h-[520px] w-full bg-[#f4f1ea]" />
    </div>
  );
}

export function SettingsForm({ businessName, address, notifyEmail }: { businessName: string; address: string; notifyEmail: string }) {
  const [state, action, pending] = useActionState(saveEmailSettingsAction, {});
  return (
    <form action={action} className="space-y-3">
      <div>
        <label className="label" htmlFor="st-name">Business name (email footer)</label>
        <input id="st-name" name="business_name" defaultValue={businessName} className="input" required />
      </div>
      <div>
        <label className="label" htmlFor="st-addr">Mailing address</label>
        <input id="st-addr" name="address" defaultValue={address} placeholder="123 Main St, City, ST 00000" className="input" />
        <p className="mt-1 text-xs text-muted">Required by anti-spam law (CAN-SPAM) in every marketing email.</p>
      </div>
      <div>
        <label className="label" htmlFor="st-notify">Send my alerts to</label>
        <input id="st-notify" name="notify_email" type="email" defaultValue={notifyEmail} placeholder="you@yourdomain.com" className="input" />
        <p className="mt-1 text-xs text-muted">Used by the &ldquo;Notify me&rdquo; automation action.</p>
      </div>
      <button className="btn-ghost" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
      <Status state={state} />
    </form>
  );
}

export function BroadcastComposer({
  audiences,
  businessName,
  address,
}: {
  audiences: { all: number; tags: { name: string; n: number }[] };
  businessName: string;
  address: string;
}) {
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("Hi {{first_name}},\n\n");
  const [segment, setSegment] = useState("");
  const [state, setState] = useState<FormState>({});
  const [pending, start] = useTransition();
  const count = segment ? (audiences.tags.find((t) => t.name === segment)?.n ?? 0) : audiences.all;

  const run = (fn: (fd: FormData) => Promise<FormState>) => (fd: FormData) =>
    start(async () => setState((await fn(fd)) ?? {}));

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <form className="card space-y-3 p-4">
        <div>
          <label className="label" htmlFor="bc-subject">Subject</label>
          <input id="bc-subject" name="subject" value={subject} onChange={(e) => setSubject(e.target.value)} className="input" maxLength={200} required />
        </div>
        <div>
          <label className="label" htmlFor="bc-segment">Audience</label>
          <select id="bc-segment" name="segment" value={segment} onChange={(e) => setSegment(e.target.value)} className="input">
            <option value="">Everyone subscribed ({audiences.all})</option>
            {audiences.tags.map((t) => (
              <option key={t.name} value={t.name}>Tagged {t.name} ({t.n})</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="bc-body">Email</label>
          <textarea id="bc-body" name="body" value={body} onChange={(e) => setBody(e.target.value)} rows={14} className="input font-mono text-[13px]" required />
          <p className="mt-1 text-xs text-muted">
            Blank line = new paragraph · **bold** · [link text](https://…) · merge tags {MERGE_TAGS.join(" ")}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
          <div className="min-w-48 flex-1">
            <label className="label" htmlFor="bc-test">Send a test to</label>
            <input id="bc-test" name="test_to" type="email" placeholder="you@yourdomain.com" className="input" />
          </div>
          <button formAction={run(sendTestEmailAction)} className="btn-ghost" disabled={pending}>Send test</button>
        </div>
        <button
          formAction={run(sendBroadcastAction)}
          onClick={(e) => {
            if (!confirm(`Send "${subject || "(no subject)"}" to ${count} contact${count === 1 ? "" : "s"} now?`)) e.preventDefault();
          }}
          className="btn-primary w-full justify-center"
          disabled={pending || count === 0}
        >
          {pending ? "Working…" : `Send to ${count} contact${count === 1 ? "" : "s"}`}
        </button>
        <Status state={state} />
      </form>
      <EmailPreview subject={subject} body={body} businessName={businessName} address={address} />
    </div>
  );
}

export function SequenceSettingsForm({ seq }: { seq: { id: number; name: string; trigger_tag: string; active: boolean } }) {
  const [state, action, pending] = useActionState(updateSequenceAction.bind(null, seq.id), {});
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <div className="min-w-48 flex-1">
        <label className="label" htmlFor="sq-name">Name</label>
        <input id="sq-name" name="name" defaultValue={seq.name} className="input" required />
      </div>
      <div className="min-w-40">
        <label className="label" htmlFor="sq-tag">Starts when tag is added</label>
        <input id="sq-tag" name="trigger_tag" defaultValue={seq.trigger_tag} className="input" required />
      </div>
      <label className="flex items-center gap-2 pb-2 text-sm">
        <input type="checkbox" name="active" defaultChecked={seq.active} /> Active
      </label>
      <button className="btn-ghost" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
      <div className="w-full"><Status state={state} /></div>
    </form>
  );
}

type Step = { id: number; delay_hours: number; subject: string; body: string };

export function StepForm({ sequenceId, step, index }: { sequenceId: number; step: Step | null; index: number }) {
  const [state, action, pending] = useActionState(saveStepAction.bind(null, sequenceId, step?.id ?? null), {});
  const hours = step?.delay_hours ?? 24;
  const inDays = hours >= 24 && hours % 24 === 0;
  return (
    <form action={action} className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">{index === 0 ? "Send" : "Wait"}</span>
        <input name="wait" type="number" min="0" step="any" defaultValue={inDays ? hours / 24 : hours} aria-label="Wait amount" className="input w-20" />
        <select name="unit" defaultValue={inDays ? "days" : "hours"} aria-label="Wait unit" className="input w-24">
          <option value="hours">hours</option>
          <option value="days">days</option>
        </select>
        <span className="text-muted">{index === 0 ? "after they're enrolled" : "after the previous email"}</span>
      </div>
      <input name="subject" defaultValue={step?.subject ?? ""} placeholder="Subject" aria-label="Subject" className="input" required />
      <textarea name="body" defaultValue={step?.body ?? "Hi {{first_name}},\n\n"} rows={7} aria-label="Email body" className="input font-mono text-[13px]" required />
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : step ? "Save step" : "Add step"}</button>
        <Status state={state} />
      </div>
    </form>
  );
}
