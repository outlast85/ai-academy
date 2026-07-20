import { describe, it, expect, vi } from "vitest";
import { buildExam, examTurn } from "@/lib/engine/examiner";
import { initialState } from "@/lib/engine/state";
import type { Unit } from "@/lib/content/schema";

const unit = {
  id: "u1",
  title: "יחידה",
  goal: "מטרה",
  estimatedMinutes: 30,
  examPassThreshold: 0.8,
  concepts: [
    { id: "c1", title: "א", teachingNotes: "n1", mcqs: [{ stem: "ש1?", options: ["נכון", "רע"], correctIndex: 0, why: "w1" }] },
    { id: "c2", title: "ב", teachingNotes: "n2", mcqs: [{ stem: "ש2?", options: ["רע", "נכון"], correctIndex: 1, why: "w2" }] },
  ],
} as unknown as Unit;

const examState = () => ({ ...initialState(), phase: "unit_exam" as const, mcqIndex: 0, examAnswers: [] });

describe("buildExam", () => {
  it("selects one question per concept deterministically", () => {
    const exam = buildExam(unit);
    expect(exam.map((q) => q.stem)).toEqual(["ש1?", "ש2?"]);
    expect(buildExam(unit)).toEqual(exam); // stable
  });
});

describe("examTurn", () => {
  it("renders the next question without a model call mid-exam", async () => {
    const gen = vi.fn();
    const r = await examTurn({ gen }, unit, buildExam(unit), examState(), 0);
    expect(gen).not.toHaveBeenCalled();
    expect(r.done).toBe(false);
    expect(r.replies[0]).toContain("ש2?");
    expect(r.state.examAnswers).toEqual([0]);
    expect(r.state.mcqIndex).toBe(1);
  });

  it("grades deterministically on the last answer and passes at threshold", async () => {
    const gen = vi.fn().mockResolvedValue("סקירה מהמודל");
    const midState = { ...examState(), mcqIndex: 1, examAnswers: [0] };
    const r = await examTurn({ gen }, unit, buildExam(unit), midState, 1); // both correct
    expect(r.done).toBe(true);
    expect(r.replies[0]).toContain("**תוצאת המבחן: 2 מתוך 2**");
    expect(r.replies[0]).toContain("עברת");
    expect(r.effects).toContainEqual({ kind: "exam_result", unitId: "u1", score: 1, passed: true, review: "סקירה מהמודל" });
    expect(r.state.phase).toBe("unit_done");
    // fresh context: the review prompt carries Q&A, never chat history
    const call = gen.mock.calls[0][0];
    expect(call.turns.at(-1).content).toContain("ש1?");
    expect(call.turns.at(-1).content).toContain("ש2?");
  });

  it("fails below threshold, logs debt, and resets to the first failed concept", async () => {
    const gen = vi.fn().mockResolvedValue("מה לחזור עליו");
    const midState = { ...examState(), mcqIndex: 1, examAnswers: [1] }; // q1 wrong
    const r = await examTurn({ gen }, unit, buildExam(unit), midState, 1); // q2 correct → 1/2 = 0.5 < 0.8
    expect(r.done).toBe(true);
    expect(r.replies[0]).toContain("**תוצאת המבחן: 1 מתוך 2**");
    expect(r.replies[0]).toContain("עוד לא");
    expect(r.effects).toContainEqual({ kind: "debt_logged", conceptId: "c1" });
    expect(r.effects.find((e) => e.kind === "exam_result")).toMatchObject({ passed: false, score: 0.5 });
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.state.conceptIndex).toBe(0); // first failed concept
  });
});
