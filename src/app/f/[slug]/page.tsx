import { notFound } from "next/navigation";
import { Check } from "lucide-react";
import { getFunnel, viewFunnel } from "@/lib/data";
import { OptInForm } from "@/components/funnel-forms";

// Public landing page. Lives outside the (crm) group so it has no app chrome.
export default async function PublicFunnel({ params, searchParams }: PageProps<"/f/[slug]">) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const preview = sp.preview === "1";
  const f = preview ? await getFunnel(slug) : await viewFunnel(slug);
  if (!f) notFound();
  const utm = Object.fromEntries(
    ["utm_source", "utm_medium", "utm_campaign"].flatMap((k) => (typeof sp[k] === "string" ? [[k, sp[k] as string]] : [])),
  );
  const bullets = f.bullets.split("\n").map((b) => b.trim()).filter(Boolean);

  return (
    <div className="min-h-screen bg-[#f4f1ea] text-neutral-900">
      <main className="mx-auto grid max-w-5xl items-center gap-10 px-4 py-12 md:grid-cols-[1.1fr_1fr] md:py-20">
        <div>
          <p className="mb-3 text-sm font-medium uppercase tracking-wide text-[#2f5d50]">Free guide</p>
          <h1 className="text-3xl font-semibold leading-tight md:text-5xl">{f.headline}</h1>
          {f.subheadline && <p className="mt-4 text-lg text-neutral-700">{f.subheadline}</p>}
          {bullets.length > 0 && (
            <ul className="mt-6 space-y-3">
              {bullets.map((b) => (
                <li key={b} className="flex gap-3">
                  <Check className="mt-0.5 size-5 shrink-0 text-[#2f5d50]" aria-hidden />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <OptInForm slug={f.slug} cta={f.cta_label} thankYou={f.thank_you} bookingUrl={f.booking_url} utm={utm} />
      </main>
      <footer className="pb-8 text-center text-xs text-neutral-500">
        Your details stay private. We&apos;ll never sell your email.
      </footer>
    </div>
  );
}
