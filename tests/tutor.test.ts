import { describe, it, expect, vi } from "vitest";
import { gotoConcept, handleTurn, startTurn, studentTurn, type TutorCtx } from "@/lib/engine/tutor";
import { buildExam } from "@/lib/engine/examiner";
import { initialState } from "@/lib/engine/state";
import type { Mcq, Unit } from "@/lib/content/schema";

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
  it("teaches concept 0 and immediately poses its check — no consent gate (v13)", async () => {
    const d = deps();
    const r = await startTurn(d, ctx, initialState());
    expect(r.replies).toHaveLength(2);
    expect(r.replies[0]).toBe("טקסט לימוד מהמודל"); // the lesson, nothing appended
    expect(r.replies[1]).toContain("שאלה על ראשון?"); // the check, as its own bubble
    expect(r.state.phase).toBe("quizzing");
    const genCall = d.gen.mock.calls[0][0];
    expect(genCall.system).toContain("מושג אחד");
    expect(genCall.turns.at(-1).content).toContain("עובדות על מושג ראשון.");
  });

  it("appends a diagram marker between lesson and quiz offer when the concept has media", async () => {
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
    // marker ends the lesson bubble; the check follows as its own reply (v13)
    expect(r.replies[0].endsWith("[[diagram:/diagrams/x.svg|ציור]]")).toBe(true);
    expect(r.replies[1]).toContain("שאלה על ראשון?");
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
    expect(r.replies[1]).toContain("שאלה על ראשון?");
  });

  it("adds no diagram marker when the concept has no media", async () => {
    const d = deps();
    const r = await startTurn(d, ctx, initialState());
    expect(r.replies[0]).not.toContain("[[diagram");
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
    expect(r.replies[1]).toBe("טקסט לימוד מהמודל"); // next concept taught...
    expect(r.replies[2]).toContain("שאלה על שני?");  // ...with its check, immediately (v13)
    expect(r.state.conceptIndex).toBe(1);
    expect(r.state.phase).toBe("quizzing");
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

  it("consent at exam-offer WITHOUT an exam stays at quiz_offer and re-offers", async () => {
    const d = deps();
    const state = { ...initialState(), phase: "quiz_offer" as const, conceptIndex: 2 };
    const r = await studentTurn(d, ctx, state, "מוכן"); // ctx has no exam
    expect(r.state).toEqual(state); // unchanged — never enters unit_exam with nothing to ask
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.replies[0]).toContain("מבחן היחידה");
    expect(d.gen).not.toHaveBeenCalled();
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
});

describe("v12: situational context + deterministic hand-back (owner bug, caught live 2026-08-13)", () => {
  it("a side question during quizzing gets the open question as context and re-shows it", async () => {
    const d = deps("תשובה עניינית");
    const state = { ...initialState(), phase: "quizzing" as const, lastWrongIndex: 0 };
    const r = await studentTurn(d, ctx, state, "אבל לא שאלת על זה?");
    const call = d.gen.mock.calls[0][0];
    expect(call.turns.at(-1).content).toContain("שאלה על ראשון?"); // the model sees the open question
    expect(call.turns.at(-1).content).toContain("התלמיד כבר ענה אפשרות 1"); // ...and the wrong pick
    expect(r.replies[0]).toBe("תשובה עניינית");
    expect(r.replies[1]).toContain("שאלה על ראשון?"); // engine hands back — model never improvises
    expect(r.state).toEqual(state);
  });

  it("a wrong answer remembers the pick and the reteach sees the full question; a correct answer clears it", async () => {
    const d = deps("הסבר מגשר");
    const state = { ...initialState(), phase: "quizzing" as const };
    const wrong = await studentTurn(d, ctx, state, "1");
    expect(wrong.state.lastWrongIndex).toBe(0);
    const reteachCall = d.gen.mock.calls[0][0];
    expect(reteachCall.turns.at(-1).content).toContain("שאלה על ראשון?");      // the question itself
    expect(reteachCall.turns.at(-1).content).toContain("מה האפשרות שהוא בחר"); // bridge instruction
    const right = await studentTurn(deps(), ctx, wrong.state, "2");
    expect(right.state.lastWrongIndex).toBeNull();
  });

  it("confusion during quizzing is anchored to the open question and re-shows it", async () => {
    const d = { gen: vi.fn().mockResolvedValue("הסבר מחדש"), classify: vi.fn().mockResolvedValue("confused") };
    const state = { ...initialState(), phase: "quizzing" as const };
    const r = await studentTurn(d, ctx, state, "לא הבנתי כלום");
    const call = d.gen.mock.calls[0][0];
    expect(call.turns.at(-1).content).toContain("שאלה על ראשון?");
    expect(r.replies[0]).toBe("הסבר מחדש");
    expect(r.replies[1]).toContain("שאלה על ראשון?");
  });
});

describe("v14: unattempted open question — clarify, don't tip (owner transcript, 2026-08-18)", () => {
  it("confusion BEFORE any attempt clarifies the stem — no reteach, no answer anywhere in the prompt", async () => {
    // The live failure: «למה אתה מתכוון?» on an open, never-attempted question
    // got a concept re-lecture, and the second one ended by naming the answer.
    const d = { gen: vi.fn().mockResolvedValue("ניסוח מחדש של השאלה"), classify: vi.fn().mockResolvedValue("confused") };
    const state = { ...initialState(), phase: "quizzing" as const };
    const r = await studentTurn(d, ctx, state, "למה אתה מתכוון? השאלה לא ברורה");
    const prompt = d.gen.mock.calls[0][0].turns.at(-1).content;
    expect(prompt).toContain("שהשאלה לא ברורה לו");       // the clarify move...
    expect(prompt).toContain("שאלה על ראשון?");            // ...anchored to the open question
    expect(prompt).not.toContain("לא הבין את המושג");      // NOT the concept-reteach move
    expect(prompt).not.toContain("התשובה הנכונה היא");     // the disclosing phrase is nowhere in the prompt
    expect(r.replies[0]).toBe("ניסוח מחדש של השאלה");
    expect(r.replies[1]).toContain("שאלה על ראשון?");      // engine hands the question back
    expect(r.state.reteachCount).toBe(1);                  // clarify climbs the shared help ladder
  });

  it("confusion AFTER a wrong attempt still walks the concept reteach ladder with full context", async () => {
    const d = { gen: vi.fn().mockResolvedValue("הסבר מחדש"), classify: vi.fn().mockResolvedValue("confused") };
    const state = { ...initialState(), phase: "quizzing" as const, lastWrongIndex: 0, reteachCount: 1 };
    const r = await studentTurn(d, ctx, state, "עדיין לא הבנתי");
    const prompt = d.gen.mock.calls[0][0].turns.at(-1).content;
    expect(prompt).toContain("לא הבין את המושג");           // concept reteach, not stem clarify
    expect(prompt).toContain("התשובה הנכונה היא אפשרות 2"); // review already revealed it — full context is safe
    expect(prompt).toContain("צעדים קטנים");                // ladder rung 2
    expect(r.replies[1]).toContain("שאלה על ראשון?");
  });

  it("a side question BEFORE any attempt gets a situation with no answer and a no-tipping instruction", async () => {
    const d = deps("תשובה עניינית");
    const state = { ...initialState(), phase: "quizzing" as const }; // classify → "question"
    await studentTurn(d, ctx, state, "מה זה בכלל מסלול?");
    const prompt = d.gen.mock.calls[0][0].turns.at(-1).content;
    expect(prompt).toContain("שאלה על ראשון?");
    expect(prompt).not.toContain("התשובה הנכונה היא");
    expect(prompt).toContain("אל תגלה ואל תרמוז");
  });

  it("warm-up side questions also withhold the answer (single-shot questions must stay cold)", async () => {
    const d = deps("תשובה קצרה");
    const state = { ...initialState(), phase: "recap" as const, warmupQueue: ["c1"] };
    const r = await handleTurn(d, ctx, [], state, "רגע, מה שואלים כאן?");
    const prompt = d.gen.mock.calls[0][0].turns.at(-1).content;
    expect(prompt).toContain("שאלה על ראשון?");
    expect(prompt).not.toContain("התשובה הנכונה היא");
    expect(r.replies[1]).toContain("שאלה על ראשון?"); // warm-up MCQ re-shown
  });
});

describe("student navigation (owner feature 2026-08-13)", () => {
  it("restart words re-teach the current concept with fresh counters, no effects", async () => {
    const d = deps("שיעור טרי");
    const state = { ...initialState(), phase: "quizzing" as const, reteachCount: 2, lastWrongIndex: 0 };
    const r = await studentTurn(d, ctx, state, "מהתחלה");
    expect(r.replies[0]).toBe("שיעור טרי");
    expect(r.replies[1]).toContain("שאלה על ראשון?");
    expect(r.state.phase).toBe("quizzing");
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
    const state = { ...initialState(), phase: "quizzing" as const, conceptIndex: 1 };
    const r = await gotoConcept(d, ctx, state, 0);
    expect(r.replies[0]).toContain("מושג ראשון");    // the announce line
    expect(r.replies[1]).toBe("שיעור רענון");        // the lesson
    expect(r.replies[2]).toContain("שאלה על ראשון?"); // its check
    expect(r.state.conceptIndex).toBe(0);
    expect(r.state.reviewReturnIndex).toBe(1);
    expect(r.state.phase).toBe("quizzing");
    expect(r.effects).toEqual([]);
  });

  it("a correct review answer returns to the frontier — mission NOT re-gated", async () => {
    const withMission = {
      ...unit,
      concepts: [
        { ...unit.concepts[0], mission: { tool: "כלי", task: "משימה", evidencePrompt: "הדבק" } },
        unit.concepts[1],
      ],
    } as unknown as typeof unit;
    const d = deps("שיעור חזית");
    const state = { ...initialState(), phase: "quizzing" as const, conceptIndex: 0, reviewReturnIndex: 1 };
    const r = await studentTurn(d, { ...ctx, unit: withMission }, state, "2"); // correct for c1
    expect(r.replies[0]).toContain("1 מתוך 1");
    expect(r.replies[0]).toContain("ממשיכים מאיפה שהיינו"); // review-return note
    expect(r.replies[1]).toBe("שיעור חזית");                // frontier re-taught
    expect(r.replies[2]).toContain("שאלה על שני?");
    expect(r.state.phase).toBe("quizzing");                  // NOT "mission"
    expect(r.state.conceptIndex).toBe(1);
    expect(r.state.reviewReturnIndex).toBeNull();
    expect(r.effects).toContainEqual({ kind: "debt_cleared", conceptId: "c1" });
  });

  it("a review past the last concept returns to the exam offer", async () => {
    const d = deps();
    const state = { ...initialState(), phase: "quizzing" as const, conceptIndex: 1, reviewReturnIndex: 2 };
    const r = await studentTurn(d, ctx, state, "1"); // correct for c2
    expect(r.replies[0]).toContain("ממשיכים מאיפה שהיינו");
    expect(r.replies[1]).toContain("מבחן היחידה");
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.state.reviewReturnIndex).toBeNull();
  });

  it("skipping a review returns to the frontier WITHOUT logging debt", async () => {
    const d = deps("שיעור חזית");
    const state = { ...initialState(), phase: "quizzing" as const, conceptIndex: 0, reviewReturnIndex: 1 };
    const r = await studentTurn(d, ctx, state, "נמשיך");
    expect(r.replies[0]).toContain("חוזרים לאיפה שהיינו");
    expect(r.state.conceptIndex).toBe(1);
    expect(r.state.reviewReturnIndex).toBeNull();
    expect(r.effects).toEqual([]); // no debt — the concept was already passed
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

describe("reteach method ladder wiring", () => {
  it("repeated wrong answers escalate the teaching method and track the count", async () => {
    const d = deps("הסבר חוזר");
    const quizzing = { ...initialState(), phase: "quizzing" as const };
    const r1 = await studentTurn(d, ctx, quizzing, "1"); // wrong (correct is 2)
    expect(r1.state.reteachCount).toBe(1);
    expect(d.gen.mock.calls[0][0].turns.at(-1).content).toContain("זווית אחרת");
    const r2 = await studentTurn(d, ctx, r1.state, "1"); // wrong again
    expect(r2.state.reteachCount).toBe(2);
    expect(d.gen.mock.calls[1][0].turns.at(-1).content).toContain("צעדים קטנים");
    const r3 = await studentTurn(d, ctx, r2.state, "1"); // still wrong
    expect(r3.state.reteachCount).toBe(3);
    expect(d.gen.mock.calls[2][0].turns.at(-1).content).toContain("מה המושג הוא ומה הוא לא");
  });

  it("passing the concept resets the ladder for the next concept", async () => {
    const d = deps();
    const struggling = { ...initialState(), phase: "quizzing" as const, reteachCount: 2 };
    const r = await studentTurn(d, ctx, struggling, "2"); // correct
    expect(r.state.reteachCount).toBe(0);
    expect(r.state.conceptIndex).toBe(1);
  });

  it("confusion also climbs the ladder", async () => {
    const d = { gen: vi.fn().mockResolvedValue("הסבר"), classify: vi.fn().mockResolvedValue("confused") };
    const s = { ...initialState(), phase: "quiz_offer" as const, reteachCount: 1 };
    const r = await studentTurn(d, ctx, s, "אני לא מבין כלום");
    expect(r.state.reteachCount).toBe(2);
    expect(d.gen.mock.calls[0][0].turns.at(-1).content).toContain("צעדים קטנים");
  });
});
