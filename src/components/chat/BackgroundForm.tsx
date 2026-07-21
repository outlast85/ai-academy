"use client";

import { useState, useTransition } from "react";
import { saveBackground } from "@/app/learn/actions";

// Onboarding (parent spec §4): the tutor personalizes analogies to the
// student's world. Skippable — skipping just means default analogies and
// being asked again next visit.
export function BackgroundForm({ onDone }: { onDone: () => void }) {
  const [value, setValue] = useState("");
  const [pending, startTransition] = useTransition();

  function submit() {
    startTransition(async () => {
      if (value.trim()) await saveBackground(value);
      onDone();
    });
  }

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
      <h2 className="font-semibold">רגע לפני שמתחילים 🙂</h2>
      <p className="mt-1 text-sm text-zinc-400">במה אתה עוסק? (כדי שההסברים ידברו בשפה שלך)</p>
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && submit()}
        placeholder="למשל: מסעדנות, הנהלת חשבונות, צבא…"
        className="mt-3 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 outline-none focus:border-zinc-500"
      />
      <div className="mt-3 flex gap-3">
        <button
          onClick={submit}
          disabled={pending}
          className="rounded-lg bg-white px-4 py-2 text-sm font-medium text-zinc-900 disabled:opacity-50"
        >
          מתחילים
        </button>
        <button onClick={() => onDone()} disabled={pending} className="text-sm text-zinc-400 hover:text-zinc-200">
          דלג
        </button>
      </div>
    </div>
  );
}
