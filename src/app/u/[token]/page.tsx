import { UnsubscribeButton } from "@/components/unsubscribe-button";

// Public page linked from every email footer. Nothing changes until the reader
// presses the button (link scanners that prefetch URLs can't unsubscribe people).
export default async function UnsubscribePage({ params }: PageProps<"/u/[token]">) {
  const { token } = await params;
  return (
    <main className="grid min-h-screen place-items-center bg-[#f4f1ea] px-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-sm ring-1 ring-black/5">
        <h1 className="text-lg font-semibold">Unsubscribe from these emails?</h1>
        <p className="mt-2 text-sm text-neutral-600">You won&apos;t get any more marketing emails from us.</p>
        <UnsubscribeButton token={token} />
      </div>
    </main>
  );
}
