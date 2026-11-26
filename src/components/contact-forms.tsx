"use client";

import { useActionState, useEffect, useRef } from "react";
import { createContactAction, importCsvAction, updateContactAction, type FormState } from "@/lib/actions";

function Status({ state }: { state: FormState }) {
  if (state.error) return <p className="text-sm text-danger" role="alert">{state.error}</p>;
  if (state.message) return <p className="text-sm text-brand" role="status">{state.message}</p>;
  return null;
}

export function NewContactForm() {
  const [state, action, pending] = useActionState(createContactAction, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);
  return (
    <form ref={ref} action={action} className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label" htmlFor="nc-first">First name</label>
          <input id="nc-first" name="first_name" className="input" />
        </div>
        <div>
          <label className="label" htmlFor="nc-last">Last name</label>
          <input id="nc-last" name="last_name" className="input" />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="nc-email">Email</label>
        <input id="nc-email" name="email" type="email" required className="input" />
      </div>
      <div>
        <label className="label" htmlFor="nc-tags">Tags (comma separated)</label>
        <input id="nc-tags" name="tags" placeholder="vip, referral" className="input" />
      </div>
      <button className="btn-primary w-full justify-center" disabled={pending}>{pending ? "Adding…" : "Add contact"}</button>
      <Status state={state} />
    </form>
  );
}

export function ImportForm() {
  const [state, action, pending] = useActionState(importCsvAction, {});
  return (
    <form action={action} className="space-y-3">
      <p className="text-xs text-muted">
        CSV with an <code>email</code> column. <code>first_name</code>, <code>last_name</code>, <code>name</code> and <code>phone</code> are picked up too. Existing emails are updated, not duplicated.
      </p>
      <input name="file" type="file" accept=".csv,text/csv" required className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-brand-soft file:px-3 file:py-2 file:text-brand" />
      <div>
        <label className="label" htmlFor="imp-tag">Tag everyone in this file (optional)</label>
        <input id="imp-tag" name="tag" placeholder="imported-mailchimp" className="input" />
      </div>
      <button className="btn-ghost w-full justify-center" disabled={pending}>{pending ? "Importing…" : "Import CSV"}</button>
      <Status state={state} />
    </form>
  );
}

type EditableContact = { id: number; email: string; first_name: string; last_name: string; phone: string; lifecycle: string };

export function EditContactForm({ contact }: { contact: EditableContact }) {
  const [state, action, pending] = useActionState(updateContactAction.bind(null, contact.id), {});
  return (
    <form action={action} className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label" htmlFor="ec-first">First name</label>
          <input id="ec-first" name="first_name" defaultValue={contact.first_name} className="input" />
        </div>
        <div>
          <label className="label" htmlFor="ec-last">Last name</label>
          <input id="ec-last" name="last_name" defaultValue={contact.last_name} className="input" />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="ec-email">Email</label>
        <input id="ec-email" name="email" type="email" required defaultValue={contact.email} className="input" />
      </div>
      <div>
        <label className="label" htmlFor="ec-phone">Phone</label>
        <input id="ec-phone" name="phone" defaultValue={contact.phone} className="input" />
      </div>
      <div>
        <label className="label" htmlFor="ec-life">Lifecycle</label>
        <select id="ec-life" name="lifecycle" defaultValue={contact.lifecycle} className="input">
          <option value="lead">Lead</option>
          <option value="client">Client</option>
          <option value="alumni">Alumni</option>
        </select>
      </div>
      <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : "Save changes"}</button>
      <Status state={state} />
    </form>
  );
}
