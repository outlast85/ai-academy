import { describe, it, expect } from "vitest";
import { resolveModels } from "@/lib/ai/models";
import { trace } from "@/lib/ai/trace";

describe("resolveModels", () => {
  it("uses dev defaults when env is empty", () => {
    expect(resolveModels({})).toEqual({
      tutor: "claude-sonnet-5",
      examiner: "claude-sonnet-5",
      router: "claude-haiku-4-5",
    });
  });

  it("honors env overrides", () => {
    expect(resolveModels({ ROUTER_MODEL: "gpt-5.6-luna" }).router).toBe("gpt-5.6-luna");
  });

  it("rejects Fable in any role (owner rule)", () => {
    expect(() => resolveModels({ TUTOR_MODEL: "claude-fable-5" })).toThrow(/fable/i);
  });
});

describe("trace", () => {
  it("passes through the wrapped function's result", async () => {
    const out = await trace("test", { a: 1 }, async () => 42);
    expect(out).toBe(42);
  });
});
