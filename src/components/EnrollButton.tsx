"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function EnrollButton({ slug, enrolled }: { slug: string; enrolled: boolean }) {
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  if (enrolled) {
    return <span className="rounded-lg bg-emerald-900/50 px-4 py-2 text-emerald-300">רשומים לקורס ✓</span>;
  }

  async function enroll() {
    setBusy(true);
    const res = await fetch("/api/enroll", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug }),
    });
    setBusy(false);
    if (res.ok) router.refresh();
  }

  return (
    <button
      onClick={enroll}
      disabled={busy}
      className="rounded-lg bg-white px-4 py-2 font-medium text-zinc-900 disabled:opacity-50"
    >
      {busy ? "נרשמים..." : "הרשמה לקורס"}
    </button>
  );
}
