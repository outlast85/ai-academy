import { describe, it, expect, vi } from "vitest";

const streamText = vi.fn();
vi.mock("ai", () => ({
  streamText: (...args: unknown[]) => streamText(...args),
  generateText: vi.fn(),
  generateObject: vi.fn(),
}));
vi.mock("@ai-sdk/anthropic", () => ({ anthropic: (id: string) => ({ modelId: id }) }));

import { makeStreamingGen } from "@/lib/ai/gen";

describe("makeStreamingGen", () => {
  it("tees deltas to onDelta and resolves the full text", async () => {
    streamText.mockReturnValue({
      textStream: (async function* () {
        yield "שלום ";
        yield "עולם";
      })(),
      text: Promise.resolve("שלום עולם"),
    });
    const deltas: string[] = [];
    const gen = makeStreamingGen("claude-sonnet-5", (t) => deltas.push(t));
    const full = await gen({ system: "מערכת", turns: [{ role: "user", content: "היי" }] });
    expect(deltas).toEqual(["שלום ", "עולם"]);
    expect(full).toBe("שלום עולם");
    const call = streamText.mock.calls[0][0];
    expect(call.instructions).toBe("מערכת"); // ai@7: instructions, not system
    expect(call.messages).toEqual([{ role: "user", content: "היי" }]);
    expect(call.model).toEqual({ modelId: "claude-sonnet-5" });
  });
});
