import { describe, it, expect } from "vitest";
import { initialState, parseState } from "@/lib/engine/state";

describe("session state", () => {
  it("initial state starts teaching concept 0", () => {
    expect(initialState()).toEqual({
      phase: "teaching",
      conceptIndex: 0,
      mcqIndex: 0,
      examAnswers: [],
      warmupQueue: [],
      reteachCount: 0,
      missionAttempts: 0,
      lastWrongIndex: null,
      reviewReturnIndex: null,
      examDraw: 0,
    });
  });

  it("states persisted before reteachCount/missionAttempts/lastWrongIndex/examDraw existed parse with the defaults", () => {
    const old = { phase: "quizzing", conceptIndex: 1, mcqIndex: 0, examAnswers: [], warmupQueue: [] };
    expect(parseState(old)).toEqual({
      ...old,
      reteachCount: 0,
      missionAttempts: 0,
      lastWrongIndex: null,
      reviewReturnIndex: null,
      examDraw: 0,
    });
  });

  it("accepts the v15 phases (course_exam) and the legacy one (quizzing)", () => {
    const final = { ...initialState(), phase: "course_exam" as const, examDraw: 2 };
    expect(parseState(final)).toEqual(final);
    expect(parseState({ ...initialState(), phase: "quizzing" }).phase).toBe("quizzing");
  });

  it("round-trips a valid state and falls back on garbage", () => {
    const s = { ...initialState(), phase: "quizzing" as const, conceptIndex: 2 };
    expect(parseState(s)).toEqual(s);
    expect(parseState(null)).toEqual(initialState());
    expect(parseState({ phase: "nope" })).toEqual(initialState());
  });
});
