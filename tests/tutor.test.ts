import { describe, it, expect, vi } from "vitest";
import { startTurn, studentTurn, type TutorCtx } from "@/lib/engine/tutor";
import { initialState } from "@/lib/engine/state";
import { QUIZ_OFFER } from "@/lib/engine/teacher";
import type { Unit } from "@/lib/content/schema";

const unit = {
  id: "u1",
  title: "יחידה",
  goal: "מטרה",
  estimatedMinutes: 30,
  examPassThreshold: 0.8,
  concepts: [
    {
      id: "c1",
      title: "מושג ראשון",
      teachingNotes: "עובדות על מושג ראשון.",
      mcqs: [{ stem: "שאלה על ראשון?", options: ["רע", "נכון", "רע2"], correctIndex: 1, why: "כי ככה" }],
    },
    {
      id: "c2",
      title: "מושג שני",
      teachingNotes: "עובדות על מושג שני.",
      mcqs: [{ stem: "שאלה על שני?", options: ["נכון", "רע"], correctIndex: 0, why: "הסבר" }],
    },
  ],
} as unknown as Unit;

const ctx: TutorCtx = { courseTitle: "קורס", courseSlug: "course", certPrep: false, unit };

function deps(genText = "טקסט לימוד מהמודל") {
  return {
    gen: vi.fn().mockResolvedValue(genText),
    classify: vi.fn().mockResolvedValue("question"),
  };
}

describe("startTurn", () => {
  it("teaches concept 0 and appends the quiz offer itself", async () => {
    const d = deps();
    const r = await startTurn(d, ctx, initialState());
    expect(r.replies).toHaveLength(1);
    expect(r.replies[0].endsWith(QUIZ_OFFER)).toBe(true);
    expect(r.state.phase).toBe("quiz_offer");
    const genCall = d.gen.mock.calls[0][0];
    expect(genCall.system).toContain("מושג אחד");
    expect(genCall.turns.at(-1).content).toContain("עובדות על מושג ראשון.");
  });
});

describe("quiz flow", () => {
  it("consent → deterministic MCQ, no model call", async () => {
    const d = deps();
    const state = { ...initialState(), phase: "quiz_offer" as const };
    const r = await studentTurn(d, ctx, state, "מוכן");
    expect(d.gen).not.toHaveBeenCalled();
    expect(r.state.phase).toBe("quizzing");
    expect(r.replies[0]).toContain("שאלה על ראשון?");
    expect(r.replies[0]).toContain("2. נכון");
  });

  it("correct answer → score-first review, pass effect, next concept taught", async () => {
    const d = deps();
    const state = { ...initialState(), phase: "quizzing" as const };
    const r = await studentTurn(d, ctx, state, "2");
    expect(r.replies[0].startsWith("**הציון שלך: 1 מתוך 1**")).toBe(true);
    expect(r.replies[0]).toContain("✅");
    expect(r.effects).toContainEqual({ kind: "concept_passed", conceptId: "c1" });
    expect(r.effects).toContainEqual({ kind: "debt_cleared", conceptId: "c1" });
    expect(r.replies[1].endsWith(QUIZ_OFFER)).toBe(true); // next concept taught
    expect(r.state.conceptIndex).toBe(1);
    expect(r.state.phase).toBe("quiz_offer");
  });

  it("wrong answer → 0/1 review with correct answer, reteach, same question re-asked", async () => {
    const d = deps("הסבר אחר לגמרי");
    const state = { ...initialState(), phase: "quizzing" as const };
    const r = await studentTurn(d, ctx, state, "1");
    expect(r.replies[0].startsWith("**הציון שלך: 0 מתוך 1**")).toBe(true);
    expect(r.replies[0]).toContain("❌");
    expect(r.replies[0]).toContain('"נכון"'); // the correct option shown
    expect(r.effects).toContainEqual({ kind: "concept_failed", conceptId: "c1" });
    expect(r.replies[1]).toBe("הסבר אחר לגמרי");
    expect(r.replies[2]).toContain("שאלה על ראשון?"); // re-asked
    expect(r.state.phase).toBe("quizzing");
    const reteach = d.gen.mock.calls[0][0];
    expect(reteach.turns.at(-1).content).toContain('"רע"'); // wrong option referenced
  });

  it("finishing the last concept offers the unit exam", async () => {
    const d = deps();
    const state = { ...initialState(), phase: "quizzing" as const, conceptIndex: 1 };
    const r = await studentTurn(d, ctx, state, "1"); // correct for c2
    expect(r.replies[1]).toContain("מבחן היחידה");
    expect(r.state.conceptIndex).toBe(2);
    expect(r.state.phase).toBe("quiz_offer");
  });

  it("consent at exam-offer position hands off to the exam with the first question", async () => {
    const d = deps();
    const state = { ...initialState(), phase: "quiz_offer" as const, conceptIndex: 2 };
    const exam = [{ stem: "שאלת מבחן ראשונה?", options: ["אופציה א", "אופציה ב"] }];
    const r = await studentTurn(d, { ...ctx, exam }, state, "מוכן");
    expect(d.gen).not.toHaveBeenCalled(); // deterministic
    expect(r.state.phase).toBe("unit_exam");
    expect(r.state.mcqIndex).toBe(0);
    expect(r.state.examAnswers).toEqual([]);
    expect(r.replies[0]).toContain("שאלת מבחן ראשונה?");
    expect(r.replies[0]).toContain("1. אופציה א");
  });
});

describe("other intents", () => {
  it("whats_next logs debt and moves on without a fight", async () => {
    const d = deps();
    const state = { ...initialState(), phase: "quiz_offer" as const };
    const r = await studentTurn(d, ctx, state, "מה הלאה?");
    expect(r.effects).toContainEqual({ kind: "debt_logged", conceptId: "c1" });
    expect(r.replies[0]).toContain("רשמתי לחזור על זה");
    expect(r.state.conceptIndex).toBe(1);
  });

  it("questions are answered from notes without state change", async () => {
    const d = deps("תשובה מהחומר");
    const state = { ...initialState(), phase: "quiz_offer" as const };
    const r = await studentTurn(d, ctx, state, "אבל למה בעצם?");
    expect(r.replies[0]).toBe("תשובה מהחומר");
    expect(r.state).toEqual(state);
    const call = d.gen.mock.calls[0][0];
    expect(call.turns.at(-1).content).toContain("אבל למה בעצם?");
  });

  it("offtopic gets a gentle deterministic redirect", async () => {
    const d = { gen: vi.fn(), classify: vi.fn().mockResolvedValue("offtopic") };
    const state = { ...initialState(), phase: "quiz_offer" as const };
    const r = await studentTurn(d, ctx, state, "מה דעתך על כדורגל?");
    expect(r.replies[0]).toContain("בוא נחזור לשיעור");
    expect(r.replies[0]).toContain("מושג ראשון");
    expect(d.gen).not.toHaveBeenCalled();
  });
});
