import Link from "next/link";
import { Search } from "lucide-react";
import { listContacts, listTags } from "@/lib/data";
import { fullName, timeAgo } from "@/lib/format";
import { ImportForm, NewContactForm } from "@/components/contact-forms";
import { Avatar } from "@/components/avatar";

export default async function ContactsPage({ searchParams }: PageProps<"/contacts">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const tag = typeof sp.tag === "string" ? sp.tag : "";
  const [contacts, tags] = await Promise.all([listContacts({ q, tag }), listTags()]);
  const tagHref = (t: string) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (t && t !== tag) p.set("tag", t);
    const s = p.toString();
    return s ? `/contacts?${s}` : "/contacts";
  };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Contacts</h1>
        <p className="text-sm text-muted">
          {contacts.length}
          {contacts.length === 200 ? "+" : ""} {q || tag ? "matching" : "shown"}
        </p>
      </header>

      <div className="grid gap-6 xl:grid-cols-[1fr_300px]">
        <div className="min-w-0 space-y-3">
          <form className="relative" role="search">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <input name="q" defaultValue={q} placeholder="Search name or email" aria-label="Search contacts" className="input pl-9" />
            {tag && <input type="hidden" name="tag" value={tag} />}
          </form>
          <div className="flex flex-wrap gap-1.5" aria-label="Filter by tag">
            {tags.map((t) => (
              <Link
                key={t.name}
                href={tagHref(t.name)}
                className={`rounded-full border px-2.5 py-1 text-xs ${
                  t.name === tag ? "border-brand bg-brand text-brand-ink" : "border-line bg-surface text-muted hover:text-foreground"
                }`}
              >
                {t.name} <span className="opacity-70">{t.n}</span>
              </Link>
            ))}
          </div>

          <div className="card overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th className="px-4 py-2.5 font-medium">Name</th>
                  <th className="px-4 py-2.5 font-medium">Tags</th>
                  <th className="px-4 py-2.5 font-medium">Source</th>
                  <th className="px-4 py-2.5 font-medium">Stage</th>
                  <th className="px-4 py-2.5 text-right font-medium">Added</th>
                </tr>
              </thead>
              <tbody>
                {contacts.map((c) => (
                  <tr key={c.id} className="border-b border-line last:border-0 hover:bg-background">
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-3">
                        <Avatar id={c.id} firstName={c.first_name} email={c.email} name={fullName(c)} size="md" />
                        <div className="min-w-0">
                          <Link href={`/contacts/${c.id}`} className="font-medium hover:underline">{fullName(c)}</Link>
                          <div className="text-xs text-muted">{c.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {c.tags.map((t) => <span key={t} className="chip">{t}</span>)}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 capitalize text-muted">{c.source}</td>
                    <td className="px-4 py-2.5 capitalize">
                      {c.lifecycle}
                      {c.email_status !== "subscribed" && <span className="ml-1 text-xs text-danger">· {c.email_status}</span>}
                    </td>
                    <td className="px-4 py-2.5 text-right text-muted">{timeAgo(c.created_at)}</td>
                  </tr>
                ))}
                {contacts.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-muted">
                      No contacts match. <Link href="/contacts" className="text-brand hover:underline">Clear filters</Link>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <aside className="space-y-4">
          <section className="card p-4">
            <h2 className="mb-3 font-medium">Add a contact</h2>
            <NewContactForm />
          </section>
          <section className="card p-4">
            <h2 className="mb-3 font-medium">Import from CSV</h2>
            <ImportForm />
          </section>
        </aside>
      </div>
    </div>
  );
}
