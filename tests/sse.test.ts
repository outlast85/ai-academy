import { describe, it, expect } from "vitest";
import { sseEncode } from "@/lib/sse";

describe("sseEncode", () => {
  it("frames a JSON event", () => {
    expect(sseEncode({ type: "delta", text: "א" })).toBe('data: {"type":"delta","text":"א"}\n\n');
  });
});
