import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, X } from "lucide-react";
import { getContact } from "@/lib/data";
import { describeEvent, fullName, money, timeAgo } from "@/lib/format";
import {
  addNoteAction,
  addTagAction,
  createDealAction,
  deleteContactAction,
  removeTagAction,
  setEmailStatusAction,
} from "@/lib/actions";
import { EditContactForm } from "@/components/contact-forms";
import { Avatar } from "@/components/avatar";

export default async function ContactPage({ params }: PageProps<"/contacts/[id]">) {
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const data = await getContact(id);
  if (!data) notFound();
  const { contact: c, events, deals } = data;
  const subscribed = c.email_status === "subscribed";
  const utm = Object.entries(c.utm ?? {});

  return (
    <div className="space-y-6">
      <Link href="/contacts" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Contacts
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-4">
          <Avatar id={c.id} firstName={c.first_name} email={c.email} name={fullName(c)} size="lg" />
          <div>
            <h1 className="text-2xl font-semibold">{fullName(c)}</h1>
            <p className="text-sm text-muted">
              {c.email} · <span className="capitalize">{c.lifecycle}</span> · from {c.source} · added {timeAgo(c.created_at)}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <form action={setEmailStatusAction.bind(null, c.id, subscribed ? "unsubscribed" : "subscribed")}>
            <button className="btn-ghost">{subscribed ? "Unsubscribe from email" : "Resubscribe"}</button>
          </form>
          <form action={deleteContactAction.bind(null, c.id)}>
            <button className="btn-ghost text-danger">Delete</button>
          </form>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        <div className="space-y-4">
          <section className="card p-4">
            <h2 className="mb-3 font-medium">Details</h2>
            <EditContactForm contact={c} />
          </section>

          <section className="card p-4">
            <h2 className="mb-3 font-medium">Tags</h2>
            <div className="mb-3 flex flex-wrap gap-1.5">
              {c.tags.map((t) => (
                <form key={t} action={removeTagAction.bind(null, c.id, t)}>
                  <button className="chip hover:bg-line" aria-label={`Remove tag ${t}`}>
                    {t} <X className="size-3" aria-hidden />
                  </button>
                </form>
              ))}
              {c.tags.length === 0 && <span className="text-sm text-muted">No tags yet</span>}
            </div>
            <form action={addTagAction.bind(null, c.id)} className="flex gap-2">
              <input name="tag" placeholder="Add tag" aria-label="New tag" className="input" required />
              <button className="btn-ghost">Add</button>
            </form>
          </section>

          <section className="card p-4">
            <h2 className="mb-3 font-medium">Deals</h2>
            <ul className="mb-3 space-y-2">
              {deals.map((d) => (
                <li key={d.id} className="flex justify-between text-sm">
                  <span>{d.title} <span className="text-muted">· {d.stage}</span></span>
                  <span className="tabular-nums">{money(d.value_cents)}</span>
                </li>
              ))}
              {deals.length === 0 && <li className="text-sm text-muted">No deals</li>}
            </ul>
            <form action={createDealAction.bind(null, c.id)} className="grid grid-cols-[1fr_90px_auto] gap-2">
              <input name="title" placeholder="Deal name" aria-label="Deal name" className="input" />
              <input name="value" type="number" min="0" step="1" placeholder="$" aria-label="Value in dollars" className="input" />
              <button className="btn-ghost">Add</button>
            </form>
          </section>

          {utm.length > 0 && (
            <section className="card p-4 text-sm">
              <h2 className="mb-2 font-medium">Attribution</h2>
              {utm.map(([k, v]) => (
                <div key={k} className="flex justify-between"><span className="text-muted">{k}</span><span>{v}</span></div>
              ))}
            </section>
          )}
        </div>

        <section className="card p-4">
          <h2 className="mb-3 font-medium">Timeline</h2>
          <form action={addNoteAction.bind(null, c.id)} className="mb-5 space-y-2">
            <textarea name="note" rows={3} placeholder="Add a note — call summary, goals, next steps…" aria-label="Note" className="input" required />
            <button className="btn-primary">Save note</button>
          </form>
          <ol className="relative space-y-4 border-l border-line pl-5">
            {events.map((e) => (
              <li key={e.id} className="relative">
                <span className={`absolute -left-[25px] top-1.5 size-2.5 rounded-full ring-4 ring-surface ${e.type === "note.added" ? "bg-[#eda100]" : "bg-brand"}`} />
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-sm font-medium">{describeEvent(e.type, e.type === "note.added" ? {} : e.payload)}</span>
                  <time className="text-xs text-muted" dateTime={new Date(e.occurred_at).toISOString()}>{timeAgo(e.occurred_at)}</time>
                </div>
                {e.type === "note.added" && <p className="mt-1 whitespace-pre-wrap text-sm text-foreground/80">{String(e.payload.text ?? "")}</p>}
                {e.type === "email.failed" && <p className="mt-1 text-xs text-danger">{String(e.payload.error ?? "")}</p>}
                {e.type === "email.sent" && typeof e.payload.send_id === "number" && (
                  <Link href={`/email/sends/${e.payload.send_id}`} className="text-xs text-brand hover:underline">View email</Link>
                )}
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
