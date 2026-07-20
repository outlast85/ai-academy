"use client";

import { useState } from "react";

export function NotifyButton({ slug }: { slug: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");

  async function notify() {
    setState("busy");
    const res = await fetch("/api/notify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug }),
    });
    setState(res.ok ? "done" : "idle");
  }

  if (state === "done") {
    return <span className="text-sm text-emerald-300">נעדכן אתכם כשהקורס ייפתח ✓</span>;
  }
  return (
    <button
      onClick={notify}
      disabled={state === "busy"}
      className="rounded-lg border border-zinc-600 px-3 py-1.5 text-sm text-zinc-200 hover:border-zinc-400 disabled:opacity-50"
    >
      עדכנו אותי
    </button>
  );
}
