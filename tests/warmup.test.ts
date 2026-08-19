import { describe, it, expect, vi } from "vitest";
import { beginRecap, handleTurn, type TutorCtx } from "@/lib/engine/tutor";
import { buildExam } from "@/lib/engine/examiner";
import { initialState, type SessionState } from "@/lib/engine/state";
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
const exam = buildExam(unit);

// v15: warm-ups are unchanged (they still ask mcqs[0] and grade deterministically),
// but resuming afterwards lands on a lesson + the continue-hint, not a check.
const CONTINUE_HINT = 'כשתהיה מוכן להמשיך — כתוב "נמשיך" 🙂';

function deps(genText = "טקסט מהמודל") {
  return { gen: vi.fn().mockResolvedValue(genText), classify: vi.fn().mockResolvedValue("question") };
}

// Session position: student already passed c1 and is on c2 (conceptIndex 1).
const midUnit: SessionState = { ...initialState(), conceptIndex: 1, phase: "quiz_offer" };

describe("beginRecap", () => {
  it("empty queue → recap reply only, phase untouched", () => {
    const r = beginRecap(ctx, midUnit, "תקציר", []);
    expect(r.replies).toEqual(["תקציר"]);
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.effects).toEqual([]);
  });

  it("non-empty queue → phase recap, recap reply + first warm-up MCQ", () => {
    const r = beginRecap(ctx, midUnit, "תקציר", ["c1"]);
    expect(r.state.phase).toBe("recap");
    expect(r.state.warmupQueue).toEqual(["c1"]);
    expect(r.replies).toHaveLength(2);
    expect(r.replies[0]).toBe("תקציר");
    expect(r.replies[1]).toContain("חימום");
    expect(r.replies[1]).toContain("שאלה על ראשון?");
  });

  it("filters concept ids that are not in this unit", () => {
    const r = beginRecap(ctx, midUnit, "תקציר", ["ghost", "c1"]);
    expect(r.state.warmupQueue).toEqual(["c1"]);
  });

  it("all-unknown queue behaves like empty", () => {
    const r = beginRecap(ctx, midUnit, "תקציר", ["ghost"]);
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.replies).toEqual(["תקציר"]);
  });
});

describe("warm-up turns via handleTurn", () => {
  const inRecap: SessionState = { ...midUnit, phase: "recap", warmupQueue: ["c1", "c2"] };

  it("correct answer → score 1/1, effects passed+cleared, next warm-up MCQ", async () => {
    const d = deps();
    const r = await handleTurn(d, ctx, exam, inRecap, "2");
    expect(r.replies[0]).toContain("**הציון שלך: 1 מתוך 1**");
    expect(r.replies[0]).toContain("✅");
    expect(r.replies[1]).toContain("שאלה על שני?");
    expect(r.state.warmupQueue).toEqual(["c2"]);
    expect(r.state.phase).toBe("recap");
    expect(r.effects).toEqual([
      { kind: "concept_passed", conceptId: "c1" },
      { kind: "debt_cleared", conceptId: "c1" },
    ]);
    expect(d.gen).not.toHaveBeenCalled(); // fully deterministic
  });

  it("wrong answer → score 0/1 with correct answer shown, effects failed+logged, still advances the queue", async () => {
    const d = deps();
    const r = await handleTurn(d, ctx, exam, inRecap, "1");
    expect(r.replies[0]).toContain("**הציון שלך: 0 מתוך 1**");
    expect(r.replies[0]).toContain('"נכון"');
    expect(r.state.warmupQueue).toEqual(["c2"]);
    expect(r.effects).toEqual([
      { kind: "concept_failed", conceptId: "c1" },
      { kind: "debt_logged", conceptId: "c1" },
    ]);
  });

  it("last warm-up answered → resume: teach current concept + the continue-hint, queue empty", async () => {
    const d = deps("שיעור על מושג שני");
    const lastOne: SessionState = { ...midUnit, phase: "recap", warmupQueue: ["c1"] };
    const r = await handleTurn(d, ctx, exam, lastOne, "2");
    expect(r.replies[0]).toContain("1 מתוך 1");
    expect(r.replies[1]).toContain("החימום הושלם");
    expect(r.replies[1]).toContain("שיעור על מושג שני");
    expect(r.replies[2]).toBe(CONTINUE_HINT); // v15: the lesson has no check after it
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.state.warmupQueue).toEqual([]);
    expect(r.state.conceptIndex).toBe(1); // position preserved
  });

  it("last warm-up when all concepts are done → exam offer", async () => {
    const d = deps();
    const atEnd: SessionState = { ...initialState(), conceptIndex: 2, phase: "recap", warmupQueue: ["c1"] };
    const r = await handleTurn(d, ctx, exam, atEnd, "2");
    expect(r.replies[1]).toContain("מבחן היחידה");
    expect(r.state.phase).toBe("quiz_offer");
  });

  it("a question during warm-up → answered from the warm-up concept, MCQ re-shown, state unchanged", async () => {
    const d = deps("תשובה קצרה");
    const r = await handleTurn(d, ctx, exam, inRecap, "רגע, למה זה ככה?");
    expect(r.replies[0]).toBe("תשובה קצרה");
    expect(r.replies[1]).toContain("שאלה על ראשון?");
    expect(r.state).toEqual(inRecap);
    const genCall = d.gen.mock.calls[0][0];
    expect(genCall.turns.at(-1).content).toContain("עובדות על מושג ראשון.");
  });

  it("phase recap with an empty queue falls through safely as quiz_offer", async () => {
    const d = deps();
    const weird: SessionState = { ...midUnit, phase: "recap", warmupQueue: [] };
    const r = await handleTurn(d, ctx, exam, weird, "מוכן");
    // v15: consent after a lesson = continue → the last concept passes and the
    // unit test is offered.
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.state.conceptIndex).toBe(2);
    expect(r.replies[0]).toContain("מבחן היחידה");
    expect(r.effects).toEqual([{ kind: "concept_passed", conceptId: "c2" }]);
  });
});
