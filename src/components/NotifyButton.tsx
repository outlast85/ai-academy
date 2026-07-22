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
    return <span className="text-sm text-chalk-yellow">נעדכן אתכם כשהקורס ייפתח ✓</span>;
  }
  return (
    <button
      onClick={notify}
      disabled={state === "busy"}
      className="rounded border border-chalk-dim/40 px-3 py-1.5 text-sm text-chalk-dim hover:text-chalk disabled:opacity-50"
    >
      עדכנו אותי
    </button>
  );
}
