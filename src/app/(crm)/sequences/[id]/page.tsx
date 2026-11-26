import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Trash2 } from "lucide-react";
import { getSequence } from "@/lib/data";
import { deleteSequenceAction, deleteStepAction, enrollExistingAction } from "@/lib/actions";
import { timeAgo } from "@/lib/format";
import { SequenceSettingsForm, StepForm } from "@/components/email-forms";

const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(0)}%` : "—");

function when(iso: string | null) {
  if (!iso) return "—";
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "now";
  const h = ms / 36e5;
  return h < 1 ? `in ${Math.ceil(ms / 6e4)}m` : h < 48 ? `in ${Math.round(h)}h` : `in ${Math.round(h / 24)}d`;
}

export default async function SequencePage({ params }: PageProps<"/sequences/[id]">) {
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const data = await getSequence(id);
  if (!data) notFound();
  const { seq, steps, enrollments, notEnrolled } = data;

  return (
    <div className="space-y-6">
      <Link href="/sequences" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Sequences
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{seq.name}</h1>
          <p className="text-sm text-muted">Anyone who gets the tag <span className="chip">{seq.trigger_tag}</span> receives these emails in order. Unsubscribing stops it.</p>
        </div>
        <form action={deleteSequenceAction.bind(null, seq.id)}>
          <button className="btn-ghost text-danger">Delete sequence</button>
        </form>
      </header>

      <section className="card p-4">
        <SequenceSettingsForm seq={seq} />
        {notEnrolled > 0 && (
          <form action={enrollExistingAction.bind(null, seq.id)} className="mt-3 flex flex-wrap items-center gap-3 border-t border-line pt-3 text-sm">
            <span className="text-muted">{notEnrolled} subscribed contact{notEnrolled === 1 ? " already has" : "s already have"} this tag but never started.</span>
            <button className="btn-ghost">Enroll them now</button>
          </form>
        )}
      </section>

      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <ol className="space-y-4">
          {steps.map((st, i) => (
            <li key={st.id} className="card p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-medium">Email {i + 1}</h2>
                <div className="flex items-center gap-3 text-xs text-muted">
                  <span>{st.sent} sent · {pct(st.opened, st.sent)} opened · {pct(st.clicked, st.sent)} clicked</span>
                  <form action={deleteStepAction.bind(null, seq.id, st.id)}>
                    <button className="rounded p-1 hover:bg-background hover:text-danger" aria-label={`Delete email ${i + 1}`}>
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  </form>
                </div>
              </div>
              <StepForm key={`${st.id}-${st.subject}-${st.delay_hours}`} sequenceId={seq.id} step={st} index={i} />
            </li>
          ))}
          <li className="card border-dashed p-4">
            <h2 className="mb-3 font-medium">Add email {steps.length + 1}</h2>
            <StepForm key={`new-${steps.length}`} sequenceId={seq.id} step={null} index={steps.length} />
          </li>
        </ol>

        <section className="card h-fit p-4">
          <h2 className="mb-3 font-medium">People in this sequence</h2>
          <ul className="space-y-2.5 text-sm">
            {enrollments.map((e) => (
              <li key={e.id} className="flex justify-between gap-2">
                <div className="min-w-0">
                  <Link href={`/contacts/${e.contact_id}`} className="block truncate font-medium hover:underline">{e.name || e.email}</Link>
                  <span className="text-xs text-muted">started {timeAgo(e.created_at)}</span>
                </div>
                <div className="shrink-0 text-right text-xs">
                  {e.status === "active" ? (
                    <>
                      <div>Email {e.step_index + 1} of {steps.length}</div>
                      <div className="text-muted">{when(e.next_run_at)}</div>
                    </>
                  ) : (
                    <span className={e.status === "stopped" ? "text-danger" : "text-brand"}>{e.status}</span>
                  )}
                </div>
              </li>
            ))}
            {enrollments.length === 0 && <li className="text-muted">Nobody yet.</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}
