"use client";

import { useActionState } from "react";
import { unsubscribeAction, type FormState } from "@/lib/actions";

export function UnsubscribeButton({ token }: { token: string }) {
  const [state, action, pending] = useActionState<FormState>(() => unsubscribeAction(token), {});
  if (state.ok) return <p className="mt-5 text-sm font-medium text-[#2f5d50]" role="status">Done — you&apos;ve been unsubscribed.</p>;
  return (
    <form action={action} className="mt-5">
      <button disabled={pending} className="w-full rounded-lg bg-[#2f5d50] px-4 py-2.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-60">
        {pending ? "Unsubscribing…" : "Yes, unsubscribe me"}
      </button>
      {state.error && <p className="mt-3 text-sm text-[#b4372f]" role="alert">{state.error}</p>}
    </form>
  );
}
