import { describe, it, expect, vi } from "vitest";
import { routeMessage } from "@/lib/engine/router";
import { initialState } from "@/lib/engine/state";

const never = vi.fn(); // classify must NOT be called on deterministic paths

describe("routeMessage deterministic shortcuts", () => {
  it("maps numeric answers during quizzing without a model call", async () => {
    const state = { ...initialState(), phase: "quizzing" as const };
    const r = await routeMessage({ classify: never }, state, "2", 4);
    expect(r).toEqual({ intent: "mcq_answer", answerIndex: 1 });
    expect(never).not.toHaveBeenCalled();
  });

  it("maps Hebrew letters א-ד during exams", async () => {
    const state = { ...initialState(), phase: "unit_exam" as const };
    const r = await routeMessage({ classify: never }, state, "ג", 4);
    expect(r).toEqual({ intent: "mcq_answer", answerIndex: 2 });
  });

  it("maps answers during the course final too (v15) — numbers and letters", async () => {
    const state = { ...initialState(), phase: "course_exam" as const };
    expect(await routeMessage({ classify: never }, state, "3", 4)).toEqual({ intent: "mcq_answer", answerIndex: 2 });
    expect(await routeMessage({ classify: never }, state, "ב", 4)).toEqual({ intent: "mcq_answer", answerIndex: 1 });
    expect(never).not.toHaveBeenCalled();
  });

  it("rejects out-of-range numbers (falls through to model)", async () => {
    const classify = vi.fn().mockResolvedValue("question");
    const state = { ...initialState(), phase: "quizzing" as const };
    const r = await routeMessage({ classify }, state, "9", 4);
    expect(r.intent).toBe("question");
    expect(classify).toHaveBeenCalled();
  });

  it("maps restart words deterministically without a model call", async () => {
    const state = { ...initialState(), phase: "quizzing" as const };
    expect((await routeMessage({ classify: never }, state, "מהתחלה", 3)).intent).toBe("restart_concept");
    expect((await routeMessage({ classify: never }, state, "התחל מחדש", 3)).intent).toBe("restart_concept");
    expect((await routeMessage({ classify: never }, state, "תסביר מהתחלה!", 3)).intent).toBe("restart_concept");
    expect(never).not.toHaveBeenCalled();
  });

  it("recognizes quiz consent words in quiz_offer phase", async () => {
    const state = { ...initialState(), phase: "quiz_offer" as const };
    expect((await routeMessage({ classify: never }, state, "מוכן", 0)).intent).toBe("quiz_consent");
    expect((await routeMessage({ classify: never }, state, "מה הלאה?", 0)).intent).toBe("whats_next");
  });

  it("parses numeric MCQ answers during recap warm-ups", async () => {
    const classify = vi.fn();
    const state = { ...initialState(), phase: "recap" as const, warmupQueue: ["c1"] };
    const r = await routeMessage({ classify }, state, "2", 3);
    expect(r).toEqual({ intent: "mcq_answer", answerIndex: 1 });
    expect(classify).not.toHaveBeenCalled();
  });

  it("delegates free text to the model with the intent labels", async () => {
    const classify = vi.fn().mockResolvedValue("confused");
    const state = { ...initialState(), phase: "teaching" as const };
    const r = await routeMessage({ classify }, state, "רגע, לא הבנתי כלום", 0);
    expect(r.intent).toBe("confused");
    const call = classify.mock.calls[0][0];
    expect(call.labels).toContain("question");
    expect(call.labels).toContain("offtopic");
  });
});
