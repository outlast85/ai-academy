"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function EnrollButton({ slug, enrolled }: { slug: string; enrolled: boolean }) {
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  if (enrolled) {
    return <span className="rounded bg-board-deep px-4 py-2 text-chalk-yellow">רשומים לקורס ✓</span>;
  }

  async function enroll() {
    setBusy(true);
    const res = await fetch("/api/enroll", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug }),
    });
    setBusy(false);
    if (res.ok) {
      router.push(`/learn/${slug}`);
    } else {
      // Session likely expired mid-visit; reload so the page re-renders the signed-out CTA.
      window.location.reload();
    }
  }

  return (
    <button
      onClick={enroll}
      disabled={busy}
      className="rounded bg-chalk-yellow px-4 py-2 font-bold text-board-deep disabled:opacity-50"
    >
      {busy ? "נרשמים..." : "הרשמה לקורס"}
    </button>
  );
}
