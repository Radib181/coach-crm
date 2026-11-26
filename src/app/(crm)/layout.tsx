import { Suspense } from "react";
import { Nav } from "@/components/nav";

export default function CrmLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="border-b border-line bg-surface md:sticky md:top-0 md:h-screen md:w-56 md:shrink-0 md:border-b-0 md:border-r">
        <div className="flex items-center gap-2 px-4 py-4">
          <span className="grid size-7 place-items-center rounded-lg bg-brand text-sm font-semibold text-brand-ink">C</span>
          <span className="font-semibold">CoachCRM</span>
        </div>
        {/* usePathname needs the request on dynamic routes, so stream the nav. */}
        <Suspense fallback={<div className="h-10 md:h-40" />}>
          <Nav />
        </Suspense>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 md:px-8">{children}</main>
    </div>
  );
}
