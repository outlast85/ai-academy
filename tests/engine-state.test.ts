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
    });
  });

  it("round-trips a valid state and falls back on garbage", () => {
    const s = { ...initialState(), phase: "quizzing" as const, conceptIndex: 2 };
    expect(parseState(s)).toEqual(s);
    expect(parseState(null)).toEqual(initialState());
    expect(parseState({ phase: "nope" })).toEqual(initialState());
  });
});
