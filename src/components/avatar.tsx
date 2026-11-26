"use client";

import { useState } from "react";

// Demo contacts (@example.com) get a stock portrait from randomuser.me matched to
// their first name, so the demo CRM looks lived-in. Real contacts always show
// initials, so a real person never appears with a stranger's face.
const WOMEN = new Set(["maya", "priya", "elena", "grace", "aisha", "hana", "zoe", "chloe", "amara", "ines"]);
const MEN = new Set(["omar", "leo", "noah", "lucas", "ravi", "daniel", "ben"]);
const EITHER = new Set(["jordan", "sam", "kai"]);

function demoPhoto(id: number, firstName: string, email: string) {
  if (!email.endsWith("@example.com")) return null;
  const first = firstName.trim().split(" ")[0]?.toLowerCase() ?? "";
  const set = WOMEN.has(first) ? "women" : MEN.has(first) ? "men" : EITHER.has(first) ? (id % 2 ? "women" : "men") : null;
  return set && `https://randomuser.me/api/portraits/${set}/${(id * 37) % 100}.jpg`;
}

function initials(name: string) {
  const parts = name.split(/[\s@.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase();
}

const SIZES = {
  sm: { box: "size-7", text: "text-[10px]", px: 28 },
  md: { box: "size-8", text: "text-[11px]", px: 32 },
  lg: { box: "size-14", text: "text-base", px: 56 },
};

export function Avatar({ id, firstName, email, name, size = "sm" }: {
  id: number; firstName: string; email: string; name: string; size?: keyof typeof SIZES;
}) {
  const [failed, setFailed] = useState(false);
  const photo = demoPhoto(id, firstName, email);
  const s = SIZES[size];
  if (photo && !failed) {
    return (
      // Plain img: tiny external demo photos, not worth the image optimizer.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={photo}
        alt=""
        width={s.px}
        height={s.px}
        loading="lazy"
        draggable={false}
        onError={() => setFailed(true)}
        className={`${s.box} shrink-0 rounded-full bg-[#ecebe6] object-cover ring-1 ring-black/5`}
      />
    );
  }
  return (
    <span className={`grid ${s.box} shrink-0 place-items-center rounded-full bg-[#ecebe6] ${s.text} font-medium text-muted`} aria-hidden>
      {initials(name)}
    </span>
  );
}
