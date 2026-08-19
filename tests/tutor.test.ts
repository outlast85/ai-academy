import { describe, it, expect, vi } from "vitest";
import { gotoConcept, handleTurn, startTurn, studentTurn, type TutorCtx } from "@/lib/engine/tutor";
import { buildExam } from "@/lib/engine/examiner";
import { initialState } from "@/lib/engine/state";
import type { Mcq, Unit } from "@/lib/content/schema";

// v15 (testing model v2, owner 2026-08-19 —
// docs/superpowers/specs/2026-08-19-unit-testing-model.md): a lesson has NO
// check after it. The lesson is followed by the deterministic continue-hint
// (or by its mission), and the student paces the course. Testing lives at unit
// boundaries only. CONTINUE_HINT is module-private in tutor.ts — pinned here
// verbatim because it is product copy.
const CONTINUE_HINT = 'כשתהיה מוכן להמשיך — כתוב "נמשיך" 🙂';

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
  it("teaches concept 0 and follows it with the continue-hint — no check exists (v15)", async () => {
    const d = deps();
    const r = await startTurn(d, ctx, initialState());
    expect(r.replies).toHaveLength(2);
    expect(r.replies[0]).toBe("טקסט לימוד מהמודל"); // the lesson, nothing appended
    expect(r.replies[1]).toBe(CONTINUE_HINT); // the pacing hint, as its own bubble
    expect(r.replies.join("\n")).not.toContain("שאלה על ראשון?"); // no per-concept MCQ anywhere
    expect(r.state.phase).toBe("quiz_offer"); // "awaiting continue"
    expect(r.effects).toEqual([]);
    const genCall = d.gen.mock.calls[0][0];
    expect(genCall.system).toContain("מושג אחד");
    expect(genCall.turns.at(-1).content).toContain("עובדות על מושג ראשון.");
  });

  it("appends a diagram marker to the lesson bubble when the concept has media", async () => {
    const d = deps("שיעור מהמודל");
    const withMedia = {
      ...unit,
      concepts: [
        {
          ...unit.concepts[0],
          media: { type: "diagram", src: "/diagrams/x.svg", alt: "ציור" },
        },
        unit.concepts[1],
      ],
    } as unknown as typeof unit;
    const r = await startTurn(d, { ...ctx, unit: withMedia }, initialState());
    expect(r.replies[0]).toContain("[[diagram:/diagrams/x.svg|ציור]]");
    // marker ends the lesson bubble; the continue-hint follows as its own reply
    expect(r.replies[0].endsWith("[[diagram:/diagrams/x.svg|ציור]]")).toBe(true);
    expect(r.replies[1]).toBe(CONTINUE_HINT);
  });

  it("appends a video marker when the concept's media is a lesson video", async () => {
    const d = deps("שיעור מהמודל");
    const withVideo = {
      ...unit,
      concepts: [
        {
          ...unit.concepts[0],
          media: { type: "video", src: "/videos/lessons/x.mp4", alt: "סרטון שיעור" },
        },
        unit.concepts[1],
      ],
    } as unknown as typeof unit;
    const r = await startTurn(d, { ...ctx, unit: withVideo }, initialState());
    expect(r.replies[0]).toContain("[[video:/videos/lessons/x.mp4|סרטון שיעור]]");
    expect(r.replies[0].endsWith("[[video:/videos/lessons/x.mp4|סרטון שיעור]]")).toBe(true);
    expect(r.replies[1]).toBe(CONTINUE_HINT);
  });

  it("adds no diagram marker when the concept has no media", async () => {
    const d = deps();
    const r = await startTurn(d, ctx, initialState());
    expect(r.replies[0]).not.toContain("[[diagram");
  });
});

describe("student-paced advance (v15 — «נמשיך» is the whole loop)", () => {
  it("«נמשיך» after a lesson passes the concept and teaches the next one — no debt, no skip line", async () => {
    const d = deps("שיעור על שני");
    const state = { ...initialState(), phase: "quiz_offer" as const };
    const r = await studentTurn(d, ctx, state, "נמשיך");
    expect(r.effects).toEqual([{ kind: "concept_passed", conceptId: "c1" }]);
    expect(r.replies).toEqual(["שיעור על שני", CONTINUE_HINT]);
    expect(r.replies[0]).not.toContain("רשמתי לחזור"); // advancing is NOT a skip anymore
    expect(r.state.conceptIndex).toBe(1);
    expect(r.state.phase).toBe("quiz_offer");
    expect(d.classify).not.toHaveBeenCalled(); // deterministic NEXT_WORD shortcut
  });

  it("a consent word after a lesson means continue too — there is nothing left to consent to", async () => {
    const d = deps("שיעור על שני");
    const state = { ...initialState(), phase: "quiz_offer" as const };
    const r = await studentTurn(d, ctx, state, "מוכן");
    expect(r.effects).toEqual([{ kind: "concept_passed", conceptId: "c1" }]);
    expect(r.replies).toEqual(["שיעור על שני", CONTINUE_HINT]);
    expect(r.state.conceptIndex).toBe(1);
    expect(d.classify).not.toHaveBeenCalled();
  });

  it("continuing past the last concept offers the unit test", async () => {
    const d = deps();
    const state = { ...initialState(), phase: "quiz_offer" as const, conceptIndex: 1 };
    const r = await studentTurn(d, ctx, state, "נמשיך");
    expect(r.replies).toHaveLength(1);
    expect(r.replies[0]).toContain("מבחן היחידה");
    expect(r.effects).toEqual([{ kind: "concept_passed", conceptId: "c2" }]);
    expect(r.state.conceptIndex).toBe(2);
    expect(r.state.phase).toBe("quiz_offer");
    expect(d.gen).not.toHaveBeenCalled(); // nothing left to teach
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

  it("consent at exam-offer WITHOUT an exam stays at quiz_offer and re-offers", async () => {
    const d = deps();
    const state = { ...initialState(), phase: "quiz_offer" as const, conceptIndex: 2 };
    const r = await studentTurn(d, ctx, state, "מוכן"); // ctx has no exam
    expect(r.state).toEqual(state); // unchanged — never enters unit_exam with nothing to ask
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.replies[0]).toContain("מבחן היחידה");
    expect(d.gen).not.toHaveBeenCalled();
  });

  it("a bare number during a lesson is just text — nothing grades, nothing advances", async () => {
    const d = deps("תשובה עניינית");
    const state = { ...initialState(), phase: "quiz_offer" as const };
    const r = await studentTurn(d, ctx, state, "2"); // would have been "the correct answer" pre-v15
    expect(d.classify).toHaveBeenCalled(); // the number was NOT intercepted as an MCQ answer
    expect(r.effects).toEqual([]);
    expect(r.state).toEqual(state);
    expect(r.replies).toEqual(["תשובה עניינית", CONTINUE_HINT]);
  });
});

describe("handleTurn (phase-dispatch facade)", () => {
  const exam: Mcq[] = [
    { stem: "שאלת מבחן 1?", options: ["נכון", "רע"], correctIndex: 0, why: "w1" },
    { stem: "שאלת מבחן 2?", options: ["רע", "נכון"], correctIndex: 1, why: "w2" },
  ];
  const examState = { ...initialState(), phase: "unit_exam" as const, conceptIndex: 2 };

  it("in unit_exam, an answer is dispatched to examTurn and advances the exam", async () => {
    const d = deps();
    const r = await handleTurn(d, ctx, exam, examState, "1");
    expect(r.state.examAnswers).toEqual([0]); // grew — the exam actually advanced
    expect(r.done).toBe(false);
    expect(r.replies[0]).toContain("שאלת מבחן 2?");
    expect(d.gen).not.toHaveBeenCalled(); // mid-exam is deterministic
  });

  it("in unit_exam, the final answer grades and reports done", async () => {
    const d = deps("סקירת הבוחן");
    const state = { ...examState, mcqIndex: 1, examAnswers: [0] };
    const r = await handleTurn(d, ctx, exam, state, "2"); // both correct
    expect(r.done).toBe(true);
    expect(r.state.examAnswers).toEqual([0, 1]);
    expect(r.replies[0]).toContain("2 מתוך 2");
    expect(r.state.phase).toBe("unit_done");
  });

  it("non-answer text mid-exam does NOT advance examAnswers", async () => {
    const d = deps("תשובה קצרה");
    const r = await handleTurn(d, ctx, exam, examState, "רגע, מה זה אומר בעצם?");
    expect(r.state.examAnswers).toEqual([]); // did not grow
    expect(r.state.mcqIndex).toBe(0);
    expect(r.state.phase).toBe("unit_exam");
    expect(r.done).toBeUndefined();
    expect(r.replies[0]).toBe("תשובה קצרה"); // answered briefly instead
    expect(r.replies[1]).toContain("שאלת מבחן 1?"); // open exam question re-shown (v12)
    const call = d.gen.mock.calls[0][0];
    expect(call.turns.at(-1).content).toContain("שאלת מבחן 1?"); // the model sees the open question
    expect(call.turns.at(-1).content).toContain("בלי לרמוז");    // ...but must not tip the answer
    expect(call.turns.at(-1).content).not.toContain("התשובה הנכונה היא"); // correct answer withheld
  });

  it("outside unit_exam it delegates to studentTurn, passing the exam through ctx", async () => {
    const d = deps();
    const state = { ...initialState(), phase: "quiz_offer" as const, conceptIndex: 2 };
    const r = await handleTurn(d, ctx, exam, state, "מוכן");
    expect(r.state.phase).toBe("unit_exam"); // exam reached studentTurn's ctx
    expect(r.replies[0]).toContain("שאלת מבחן 1?");
  });

  it("consent word mid-exam re-shows the current exam question and preserves answers", async () => {
    const d = deps();
    const exam = buildExam(unit);
    const midExam = { ...initialState(), conceptIndex: 2, phase: "unit_exam" as const, mcqIndex: 1, examAnswers: [1] };
    const r = await handleTurn(d, ctx, exam, midExam, "כן");
    expect(r.replies[0]).toContain("אנחנו באמצע המבחן");
    expect(r.replies[0]).toContain(exam[1].stem);
    expect(r.state.examAnswers).toEqual([1]); // NOT reset
    expect(r.state.phase).toBe("unit_exam");
    expect(d.gen).not.toHaveBeenCalled();
  });

  it("a session persisted mid-«quizzing» (pre-v15) lands on the continue flow, not on a dead check", async () => {
    const d = deps("שיעור על שני");
    const legacy = { ...initialState(), phase: "quizzing" as const };
    const r = await handleTurn(d, ctx, exam, legacy, "נמשיך");
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.state.conceptIndex).toBe(1);
    expect(r.replies).toEqual(["שיעור על שני", CONTINUE_HINT]);
    expect(r.effects).toEqual([{ kind: "concept_passed", conceptId: "c1" }]);
  });

  it("a number in a legacy «quizzing» session grades nothing — the check it belonged to is gone", async () => {
    const d = deps("תשובה עניינית");
    const legacy = { ...initialState(), phase: "quizzing" as const };
    const r = await handleTurn(d, ctx, exam, legacy, "2");
    expect(r.effects).toEqual([]);
    expect(r.state.conceptIndex).toBe(0);
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.replies).toEqual(["תשובה עניינית", CONTINUE_HINT]);
  });
});

describe("side conversations during a lesson (v15: no open question to hand back)", () => {
  it("a question is answered from the notes and the continue-hint keeps the student oriented", async () => {
    const d = deps("תשובה עניינית");
    const state = { ...initialState(), phase: "quiz_offer" as const };
    const r = await studentTurn(d, ctx, state, "אבל לא הבנתי משהו קטן");
    const prompt = d.gen.mock.calls[0][0].turns.at(-1).content;
    expect(prompt).toContain("עובדות על מושג ראשון."); // scoped to the concept's notes
    expect(prompt).not.toContain("יש כרגע שאלה פתוחה"); // no open question exists during a lesson
    expect(r.replies).toEqual(["תשובה עניינית", CONTINUE_HINT]);
    expect(r.state).toEqual(state);
  });

  it("confusion re-teaches and re-shows the continue-hint, climbing the ladder", async () => {
    const d = { gen: vi.fn().mockResolvedValue("הסבר מחדש"), classify: vi.fn().mockResolvedValue("confused") };
    const state = { ...initialState(), phase: "quiz_offer" as const };
    const r = await studentTurn(d, ctx, state, "לא הבנתי כלום");
    const prompt = d.gen.mock.calls[0][0].turns.at(-1).content;
    expect(prompt).toContain("לא הבין את המושג");
    expect(prompt).toContain("זווית אחרת"); // ladder rung 1
    expect(r.replies).toEqual(["הסבר מחדש", CONTINUE_HINT]);
    expect(r.state.reteachCount).toBe(1);
    expect(r.state.phase).toBe("quiz_offer");
  });
});

describe("v12 regression: exams stay un-tippable and the engine hands the question back", () => {
  it("confusion mid-exam is anchored to the exam question and never reveals the answer", async () => {
    const exam: Mcq[] = [{ stem: "שאלת מבחן 1?", options: ["נכון", "רע"], correctIndex: 0, why: "w" }];
    const d = { gen: vi.fn().mockResolvedValue("הסבר מחדש"), classify: vi.fn().mockResolvedValue("confused") };
    const state = { ...initialState(), phase: "unit_exam" as const, conceptIndex: 2 };
    const r = await handleTurn(d, ctx, exam, state, "לא הבנתי את השאלה");
    const prompt = d.gen.mock.calls[0][0].turns.at(-1).content;
    expect(prompt).toContain("שאלת מבחן 1?");
    expect(prompt).toContain("בלי לרמוז");
    expect(prompt).not.toContain("התשובה הנכונה היא");
    expect(r.replies[0]).toBe("הסבר מחדש");
    expect(r.replies[1]).toContain("שאלת מבחן 1?"); // engine hands the exam question back
    expect(r.state.examAnswers).toEqual([]);
  });

  it("warm-up side questions also withhold the answer (single-shot questions must stay cold)", async () => {
    const d = deps("תשובה קצרה");
    const state = { ...initialState(), phase: "recap" as const, warmupQueue: ["c1"] };
    const r = await handleTurn(d, ctx, [], state, "רגע, מה שואלים כאן?");
    const prompt = d.gen.mock.calls[0][0].turns.at(-1).content;
    expect(prompt).toContain("שאלה על ראשון?");
    expect(prompt).not.toContain("התשובה הנכונה היא");
    expect(prompt).toContain("אל תגלה ואל תרמוז");
    expect(r.replies[1]).toContain("שאלה על ראשון?"); // warm-up MCQ re-shown
  });
});

describe("student navigation (owner feature 2026-08-13)", () => {
  it("restart words re-teach the current lesson with fresh counters, no effects", async () => {
    const d = deps("שיעור טרי");
    const state = { ...initialState(), phase: "quiz_offer" as const, reteachCount: 2, lastWrongIndex: 0 };
    const r = await studentTurn(d, ctx, state, "מהתחלה");
    expect(r.replies).toEqual(["שיעור טרי", CONTINUE_HINT]);
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.state.conceptIndex).toBe(0); // same concept, from the top
    expect(r.state.reteachCount).toBe(0);
    expect(r.state.lastWrongIndex).toBeNull();
    expect(r.effects).toEqual([]);
  });

  it("restart mid-exam yields the deterministic midway reminder, exam untouched", async () => {
    const exam: Mcq[] = [{ stem: "שאלת מבחן 1?", options: ["נכון", "רע"], correctIndex: 0, why: "w" }];
    const d = deps();
    const state = { ...initialState(), phase: "unit_exam" as const, conceptIndex: 2 };
    const r = await handleTurn(d, ctx, exam, state, "מהתחלה");
    expect(r.replies[0]).toContain("אנחנו באמצע המבחן");
    expect(r.replies[0]).toContain("שאלת מבחן 1?");
    expect(r.state).toEqual(state);
    expect(d.gen).not.toHaveBeenCalled();
  });

  it("gotoConcept jumps back, announces the review, and records the frontier", async () => {
    const d = deps("שיעור רענון");
    const state = { ...initialState(), phase: "quiz_offer" as const, conceptIndex: 1 };
    const r = await gotoConcept(d, ctx, state, 0);
    expect(r.replies[0]).toContain("מושג ראשון"); // the announce line
    expect(r.replies[1]).toBe("שיעור רענון");     // the lesson
    expect(r.replies[2]).toBe(CONTINUE_HINT);      // ...and the pacing hint
    expect(r.state.conceptIndex).toBe(0);
    expect(r.state.reviewReturnIndex).toBe(1);
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.effects).toEqual([]);
  });

  it("continuing out of a review returns to the frontier — no progress is re-recorded", async () => {
    const d = deps("שיעור חזית");
    const state = { ...initialState(), phase: "quiz_offer" as const, conceptIndex: 0, reviewReturnIndex: 1 };
    const r = await studentTurn(d, ctx, state, "כן");
    expect(r.replies[0]).toContain("ממשיכים מאיפה שהיינו"); // review-return note
    expect(r.replies[0]).toContain("שיעור חזית");           // frontier re-taught
    expect(r.replies[1]).toBe(CONTINUE_HINT);
    expect(r.state.conceptIndex).toBe(1);
    expect(r.state.reviewReturnIndex).toBeNull();
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.effects).toEqual([]); // the reviewed concept was already passed
  });

  it("«נמשיך» during a review returns to the frontier WITHOUT logging debt", async () => {
    const d = deps("שיעור חזית");
    const state = { ...initialState(), phase: "quiz_offer" as const, conceptIndex: 0, reviewReturnIndex: 1 };
    const r = await studentTurn(d, ctx, state, "נמשיך");
    expect(r.replies[0]).toContain("חוזרים לאיפה שהיינו");
    expect(r.replies[0]).toContain("שיעור חזית");
    expect(r.state.conceptIndex).toBe(1);
    expect(r.state.reviewReturnIndex).toBeNull();
    expect(r.effects).toEqual([]);
  });

  it("a review whose frontier sits past the last concept returns to the exam offer", async () => {
    const d = deps();
    const state = { ...initialState(), phase: "quiz_offer" as const, conceptIndex: 1, reviewReturnIndex: 2 };
    const r = await studentTurn(d, ctx, state, "נמשיך");
    expect(r.replies[0]).toContain("חוזרים לאיפה שהיינו");
    expect(r.replies[0]).toContain("מבחן היחידה");
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.state.conceptIndex).toBe(2);
    expect(r.state.reviewReturnIndex).toBeNull();
  });
});

describe("other intents", () => {
  it("offtopic gets a gentle deterministic redirect", async () => {
    const d = { gen: vi.fn(), classify: vi.fn().mockResolvedValue("offtopic") };
    const state = { ...initialState(), phase: "quiz_offer" as const };
    const r = await studentTurn(d, ctx, state, "מה דעתך על כדורגל?");
    expect(r.replies[0]).toContain("בוא נחזור לשיעור");
    expect(r.replies[0]).toContain("מושג ראשון");
    expect(d.gen).not.toHaveBeenCalled();
  });

  it("an unclassifiable message falls back to answering about the current material", async () => {
    const d = deps("תשובה מהחומר");
    const state = { ...initialState(), phase: "quiz_offer" as const };
    const r = await studentTurn(d, ctx, state, "אבל למה בעצם?");
    expect(r.replies[0]).toBe("תשובה מהחומר");
    expect(r.state).toEqual(state);
    const call = d.gen.mock.calls[0][0];
    expect(call.turns.at(-1).content).toContain("אבל למה בעצם?");
  });
});

describe("reteach method ladder wiring", () => {
  it("repeated confusion escalates the teaching method and tracks the count", async () => {
    const d = { gen: vi.fn().mockResolvedValue("הסבר חוזר"), classify: vi.fn().mockResolvedValue("confused") };
    const s0 = { ...initialState(), phase: "quiz_offer" as const };
    const r1 = await studentTurn(d, ctx, s0, "לא הבנתי");
    expect(r1.state.reteachCount).toBe(1);
    expect(d.gen.mock.calls[0][0].turns.at(-1).content).toContain("זווית אחרת");
    const r2 = await studentTurn(d, ctx, r1.state, "עדיין לא הבנתי");
    expect(r2.state.reteachCount).toBe(2);
    expect(d.gen.mock.calls[1][0].turns.at(-1).content).toContain("צעדים קטנים");
    const r3 = await studentTurn(d, ctx, r2.state, "ממש לא הבנתי");
    expect(r3.state.reteachCount).toBe(3);
    expect(d.gen.mock.calls[2][0].turns.at(-1).content).toContain("מה המושג הוא ומה הוא לא");
  });

  it("advancing to the next concept resets the ladder", async () => {
    const d = deps();
    const struggling = { ...initialState(), phase: "quiz_offer" as const, reteachCount: 2 };
    const r = await studentTurn(d, ctx, struggling, "נמשיך");
    expect(r.state.reteachCount).toBe(0);
    expect(r.state.conceptIndex).toBe(1);
  });
});
