import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getAudiences, getEmailOverview } from "@/lib/data";
import { BroadcastComposer } from "@/components/email-forms";

export default async function NewBroadcastPage() {
  const [audiences, { settings }] = await Promise.all([getAudiences(), getEmailOverview()]);
  return (
    <div className="space-y-6">
      <Link href="/email" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Email
      </Link>
      <header>
        <h1 className="text-2xl font-semibold">New broadcast</h1>
        <p className="text-sm text-muted">Goes to subscribed contacts only. Unsubscribed and bounced contacts are always skipped.</p>
      </header>
      <BroadcastComposer audiences={audiences} businessName={settings.business_name} address={settings.address} />
    </div>
  );
}
