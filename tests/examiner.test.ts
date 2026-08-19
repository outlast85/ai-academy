import { describe, it, expect, vi } from "vitest";
import {
  buildCourseExam,
  buildExam,
  courseExamTurn,
  COURSE_FINAL_UNIT_ID,
  examTurn,
  PASS_BAR,
  RETAKE_OFFER,
} from "@/lib/engine/examiner";
import { initialState } from "@/lib/engine/state";
import type { Unit } from "@/lib/content/schema";

// v15 (testing model v2, owner 2026-08-19): the unit test is the ONLY gate
// inside a unit — one question per concept, 60% bar, every miss retaught once
// (no retest), below-bar sittings retaken with a rotated draw. The course final
// grades the whole course with no gate at all.

const TUTOR_SYSTEM = "מערכת המורה";

function mcq(stem: string, correctIndex: number) {
  return { stem, options: ["אפשרות א", "אפשרות ב"], correctIndex, why: `למה ${stem}` };
}

const unit = {
  id: "u1",
  title: "יחידה",
  goal: "מטרה",
  estimatedMinutes: 30,
  examPassThreshold: 0.8, // vestigial in v15 — the engine ignores it
  concepts: [
    { id: "c1", title: "א", teachingNotes: "n1", mcqs: [mcq("ש1א?", 0), mcq("ש1ב?", 1)] },
    { id: "c2", title: "ב", teachingNotes: "n2", mcqs: [mcq("ש2א?", 1), mcq("ש2ב?", 0)] },
    { id: "c3", title: "ג", teachingNotes: "n3", mcqs: [mcq("ש3א?", 0), mcq("ש3ב?", 1)] },
  ],
} as unknown as Unit;

const examState = () => ({ ...initialState(), phase: "unit_exam" as const, mcqIndex: 0, examAnswers: [] });

/** Answers the whole exam correctly except the given question indexes. */
function answers(exam: Array<{ correctIndex: number }>, wrong: number[] = []): number[] {
  return exam.map((q, i) => (wrong.includes(i) ? (q.correctIndex + 1) % 2 : q.correctIndex));
}

/** Drives examTurn to its LAST answer: state carries everything but the final pick. */
function atLastQuestion(exam: Array<{ correctIndex: number }>, picks: number[]) {
  return { ...examState(), mcqIndex: exam.length - 1, examAnswers: picks.slice(0, -1) };
}

describe("buildExam", () => {
  it("selects one question per concept deterministically", () => {
    const exam = buildExam(unit);
    expect(exam.map((q) => q.stem)).toEqual(["ש1א?", "ש2ב?", "ש3א?"]);
    expect(buildExam(unit)).toEqual(exam); // stable
    expect(exam).toHaveLength(unit.concepts.length);
  });

  it("a retake draw rotates every concept's question — a retake is never the same paper (v15)", () => {
    const first = buildExam(unit, 0);
    const retake = buildExam(unit, 1);
    expect(retake.map((q) => q.stem)).toEqual(["ש1ב?", "ש2א?", "ש3ב?"]);
    retake.forEach((q, i) => expect(q.stem).not.toBe(first[i].stem));
    // ...and the draw wraps around the bank instead of running out.
    expect(buildExam(unit, 2)).toEqual(first);
  });
});

describe("examTurn", () => {
  it("renders the next question without a model call mid-exam", async () => {
    const gen = vi.fn();
    const exam = buildExam(unit);
    const r = await examTurn({ gen }, unit, exam, examState(), 0, TUTOR_SYSTEM);
    expect(gen).not.toHaveBeenCalled();
    expect(r.done).toBe(false);
    expect(r.replies[0]).toContain("ש2ב?");
    expect(r.state.examAnswers).toEqual([0]);
    expect(r.state.mcqIndex).toBe(1);
  });

  it("a clean pass grades deterministically, closes the unit, and reteaches nothing", async () => {
    const gen = vi.fn().mockResolvedValue("סקירה מהמודל");
    const exam = buildExam(unit);
    const picks = answers(exam);
    const r = await examTurn({ gen }, unit, exam, atLastQuestion(exam, picks), picks[2], TUTOR_SYSTEM);
    expect(r.done).toBe(true);
    expect(r.replies[0]).toContain("**תוצאת המבחן: 3 מתוך 3**");
    expect(r.replies[0]).toContain("עברת! היחידה הושלמה 🎉");
    expect(r.replies[0]).not.toContain("נעבור יחד על מה שפספסת");
    expect(r.replies).toEqual([r.replies[0], "סקירה מהמודל"]); // headline + review, nothing else
    expect(r.effects).toEqual([{ kind: "exam_result", unitId: "u1", score: 1, passed: true, review: "סקירה מהמודל" }]);
    expect(r.state.phase).toBe("unit_done");
    expect(r.state.examDraw).toBe(0); // no retake queued
    // fresh context: the review prompt carries Q&A, never chat history
    expect(gen).toHaveBeenCalledTimes(1);
    const call = gen.mock.calls[0][0];
    expect(call.turns.at(-1).content).toContain("ש1א?");
    expect(call.turns.at(-1).content).toContain("ש3א?");
  });

  it("passes at 60% and reteaches each miss once — the unit's own threshold is ignored (v15)", async () => {
    const gen = vi.fn().mockResolvedValueOnce("סקירה").mockResolvedValueOnce("הסבר מגשר");
    const exam = buildExam(unit);
    const picks = answers(exam, [1]); // 2/3 = 0.667 ≥ 0.6, but < the unit's 0.8
    expect(PASS_BAR).toBe(0.6);
    expect(unit.examPassThreshold).toBe(0.8);
    const r = await examTurn({ gen }, unit, exam, atLastQuestion(exam, picks), picks[2], TUTOR_SYSTEM);
    expect(r.replies[0]).toContain("**תוצאת המבחן: 2 מתוך 3**");
    expect(r.replies[0]).toContain("עברת! היחידה הושלמה 🎉 לפני שממשיכים — נעבור יחד על מה שפספסת.");
    expect(r.replies[1]).toBe("סקירה");
    expect(r.replies[2]).toBe("הסבר מגשר"); // ONE reteach for the one miss — and no retest
    expect(r.replies).toHaveLength(3);
    expect(r.replies).not.toContain(RETAKE_OFFER);
    expect(r.effects).toEqual([
      { kind: "debt_logged", conceptId: "c2" },
      { kind: "exam_result", unitId: "u1", score: 2 / 3, passed: true, review: "סקירה" },
    ]);
    expect(r.state.phase).toBe("unit_done");
    // The reteach is bridged to the wrong pick and generated with the TUTOR's system.
    const reteach = gen.mock.calls[1][0];
    expect(reteach.system).toBe(TUTOR_SYSTEM);
    expect(reteach.turns.at(-1).content).toContain("ש2ב?");                  // the missed question
    expect(reteach.turns.at(-1).content).toContain("מה האפשרות שהוא בחר");   // the bridge instruction
    expect(reteach.turns.at(-1).content).toContain("n2");                    // the concept's notes
  });

  it("below the bar: misses retaught, retake offered, and the next draw rotated", async () => {
    const gen = vi.fn()
      .mockResolvedValueOnce("מה לחזור עליו")
      .mockResolvedValueOnce("הסבר על 1")
      .mockResolvedValueOnce("הסבר על 3");
    const exam = buildExam(unit);
    const picks = answers(exam, [0, 2]); // 1/3 = 0.333 < 0.6
    const r = await examTurn({ gen }, unit, exam, atLastQuestion(exam, picks), picks[2], TUTOR_SYSTEM);
    expect(r.done).toBe(true);
    expect(r.replies[0]).toContain("**תוצאת המבחן: 1 מתוך 3**");
    expect(r.replies[0]).toContain("עוד לא — נעבור יחד על מה שפספסת, ואז ננסה את המבחן שוב.");
    expect(r.replies[1]).toBe("מה לחזור עליו");
    expect(r.replies[2]).toBe("הסבר על 1"); // reteaches stream in question order
    expect(r.replies[3]).toBe("הסבר על 3");
    expect(r.replies[4]).toBe(RETAKE_OFFER); // the retake starts on the student's consent
    expect(r.effects).toEqual([
      { kind: "debt_logged", conceptId: "c1" },
      { kind: "debt_logged", conceptId: "c3" },
      { kind: "exam_result", unitId: "u1", score: 1 / 3, passed: false, review: "מה לחזור עליו" },
    ]);
    // Back at the exam-offer position with a fresh paper queued.
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.state.conceptIndex).toBe(unit.concepts.length);
    expect(r.state.mcqIndex).toBe(0);
    expect(r.state.examAnswers).toEqual([]);
    expect(r.state.examDraw).toBe(1);
    expect(buildExam(unit, r.state.examDraw).map((q) => q.stem)).not.toEqual(exam.map((q) => q.stem));
  });
});

describe("course final (v15)", () => {
  const unitB = {
    id: "u2",
    title: "יחידה ב",
    goal: "מטרה",
    estimatedMinutes: 30,
    examPassThreshold: 0.8,
    concepts: [
      { id: "d1", title: "ד", teachingNotes: "n4", mcqs: [mcq("ש4א?", 0), mcq("ש4ב?", 1)] },
      { id: "d2", title: "ה", teachingNotes: "n5", mcqs: [mcq("ש5א?", 1), mcq("ש5ב?", 0)] },
    ],
  } as unknown as Unit;

  it("buildCourseExam asks one question per concept across every unit, from a rotated bank slot", () => {
    const { exam, concepts } = buildCourseExam([unit, unitB]);
    expect(concepts.map((c) => c.id)).toEqual(["c1", "c2", "c3", "d1", "d2"]);
    expect(exam).toHaveLength(concepts.length);
    expect(exam.map((q) => q.stem)).toEqual(["ש1ב?", "ש2א?", "ש3ב?", "ש4א?", "ש5ב?"]);
    // ...and it is not a replay of the first unit-test sitting.
    const firstSitting = buildExam(unit, 0);
    exam.slice(0, 3).forEach((q, i) => expect(q.stem).not.toBe(firstSitting[i].stem));
  });

  it("mid-final, the next question is rendered without a model call", async () => {
    const gen = vi.fn();
    const { exam, concepts } = buildCourseExam([unit, unitB]);
    const state = { ...initialState(), phase: "course_exam" as const, mcqIndex: 0, examAnswers: [] };
    const r = await courseExamTurn({ gen }, concepts, exam, state, 0, TUTOR_SYSTEM);
    expect(gen).not.toHaveBeenCalled();
    expect(r.done).toBe(false);
    expect(r.replies[0]).toContain("ש2א?");
    expect(r.state.examAnswers).toEqual([0]);
    expect(r.state.mcqIndex).toBe(1);
  });

  it("the final has NO gate: a low score still completes the course, misses retaught", async () => {
    const gen = vi.fn()
      .mockResolvedValueOnce("סקירה מסכמת")
      .mockResolvedValueOnce("הסבר על 1")
      .mockResolvedValueOnce("הסבר על 2")
      .mockResolvedValueOnce("הסבר על 3")
      .mockResolvedValueOnce("הסבר על 4");
    const { exam, concepts } = buildCourseExam([unit, unitB]);
    const picks = answers(exam, [0, 1, 2, 3]); // 1/5 = 0.2 — far below any bar
    const state = { ...initialState(), phase: "course_exam" as const, mcqIndex: exam.length - 1, examAnswers: picks.slice(0, -1) };
    const r = await courseExamTurn({ gen }, concepts, exam, state, picks[4], TUTOR_SYSTEM);
    expect(r.done).toBe(true);
    expect(r.replies[0]).toContain("**תוצאת המבחן המסכם: 1 מתוך 5**");
    expect(r.replies[0]).toContain("סיימת את הקורס! 🎉 לפני שנפרדים — נעבור יחד על מה שפספסת.");
    expect(r.replies).toHaveLength(6); // headline + review + 4 reteaches
    expect(r.effects).toEqual([
      { kind: "debt_logged", conceptId: "c1" },
      { kind: "debt_logged", conceptId: "c2" },
      { kind: "debt_logged", conceptId: "c3" },
      { kind: "debt_logged", conceptId: "d1" },
      { kind: "exam_result", unitId: COURSE_FINAL_UNIT_ID, score: 0.2, passed: true, review: "סקירה מסכמת" },
    ]);
    expect(COURSE_FINAL_UNIT_ID).toBe("__course__");
    expect(r.state.phase).toBe("unit_done");
    // Reteaches run on the tutor's system, bridged to each wrong pick.
    expect(gen.mock.calls[1][0].system).toBe(TUTOR_SYSTEM);
    expect(gen.mock.calls[1][0].turns.at(-1).content).toContain("ש1ב?");
  });

  it("a perfect final closes the course with no reteaches", async () => {
    const gen = vi.fn().mockResolvedValue("סקירה מסכמת");
    const { exam, concepts } = buildCourseExam([unit, unitB]);
    const picks = answers(exam);
    const state = { ...initialState(), phase: "course_exam" as const, mcqIndex: exam.length - 1, examAnswers: picks.slice(0, -1) };
    const r = await courseExamTurn({ gen }, concepts, exam, state, picks[4], TUTOR_SYSTEM);
    expect(r.replies[0]).toContain("**תוצאת המבחן המסכם: 5 מתוך 5**");
    expect(r.replies[0]).toContain("סיימת את הקורס בשלמות! 🎉");
    expect(r.replies).toHaveLength(2);
    expect(r.effects).toEqual([
      { kind: "exam_result", unitId: COURSE_FINAL_UNIT_ID, score: 1, passed: true, review: "סקירה מסכמת" },
    ]);
    expect(gen).toHaveBeenCalledTimes(1);
  });
});
