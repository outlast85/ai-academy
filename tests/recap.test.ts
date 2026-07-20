import { describe, it, expect, vi } from "vitest";
import { needsRecap, gapDays, buildRecap } from "@/lib/engine/recap";
import type { Unit } from "@/lib/content/schema";

const unit = {
  id: "u1",
  title: "יחידה",
  goal: "g",
  estimatedMinutes: 30,
  examPassThreshold: 0.8,
  concepts: [
    { id: "c1", title: "א", teachingNotes: "חומר א", mcqs: [] },
    { id: "c2", title: "ב", teachingNotes: "חומר ב", mcqs: [] },
    { id: "c3", title: "ג", teachingNotes: "חומר ג", mcqs: [] },
  ],
} as unknown as Unit;

describe("gap detection", () => {
  it("no recap within 24 hours, recap after", () => {
    const last = new Date("2026-07-20T00:00:00Z");
    expect(needsRecap(last, new Date("2026-07-20T23:00:00Z"))).toBe(false);
    expect(needsRecap(last, new Date("2026-07-21T01:00:00Z"))).toBe(true);
    expect(gapDays(last, new Date("2026-07-27T01:00:00Z"))).toBe(7);
  });
});

describe("buildRecap", () => {
  it("uses passed concepts' notes and queues debt first, then stalest", async () => {
    const gen = vi.fn().mockResolvedValue("סיכום חוזר");
    const r = await buildRecap({ gen }, {
      unit,
      passedRows: [
        { conceptId: "c1", lastReviewedAt: new Date("2026-07-01") },
        { conceptId: "c2", lastReviewedAt: new Date("2026-07-15") },
      ],
      openDebtIds: ["c3"],
      gapDays: 3,
    });
    expect(r.reply).toBe("סיכום חוזר");
    expect(r.warmupQueue).toEqual(["c3", "c1"]); // debt first, then stalest
    const prompt = gen.mock.calls[0][0].turns.at(-1).content;
    expect(prompt).toContain("חומר א");
    expect(prompt).toContain("חומר ב");
    expect(prompt).not.toContain("חומר ג"); // not passed — not in recap notes
  });

  it("long gaps ask for a fuller recap", async () => {
    const gen = vi.fn().mockResolvedValue("x");
    await buildRecap({ gen }, { unit, passedRows: [{ conceptId: "c1", lastReviewedAt: new Date() }], openDebtIds: [], gapDays: 14 });
    expect(gen.mock.calls[0][0].turns.at(-1).content).toContain("מפורט");
  });

  it("fresh student → deterministic welcome, no model call", async () => {
    const gen = vi.fn();
    const r = await buildRecap({ gen }, { unit, passedRows: [], openDebtIds: [], gapDays: 5 });
    expect(r.reply).toBe("ברוכים השבים! ממשיכים מאיפה שעצרנו.");
    expect(r.warmupQueue).toEqual([]);
    expect(gen).not.toHaveBeenCalled();
  });
});
