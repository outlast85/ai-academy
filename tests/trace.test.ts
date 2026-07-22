import { describe, it, expect, vi, afterEach } from "vitest";
import { trace } from "@/lib/ai/trace";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("trace", () => {
  it("without LANGSMITH_API_KEY it is a pure pass-through (no network)", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const result = await trace("gen", { modelId: "m" }, async () => "טקסט");
    expect(result).toBe("טקסט");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("with a key it posts an llm run with model, usage and output", async () => {
    vi.stubEnv("LANGSMITH_API_KEY", "lsv2_test");
    vi.stubEnv("LANGSMITH_PROJECT", "ai-academy-test");
    vi.stubEnv("LANGSMITH_WORKSPACE_ID", "ws-1");
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    const result = await trace("gen", { modelId: "claude-sonnet-5" }, async (record) => {
      record?.({
        input: { system: "מערכת" },
        output: "תשובה",
        usage: { inputTokens: 100, outputTokens: 25 },
      });
      return "תשובה";
    });

    expect(result).toBe("תשובה");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.smith.langchain.com/runs");
    expect(init.headers["x-api-key"]).toBe("lsv2_test");
    expect(init.headers["x-tenant-id"]).toBe("ws-1"); // org keys 403 without it
    const body = JSON.parse(init.body);
    expect(body.name).toBe("gen");
    expect(body.run_type).toBe("llm");
    expect(body.session_name).toBe("ai-academy-test");
    expect(body.extra.metadata.ls_model_name).toBe("claude-sonnet-5");
    expect(body.extra.metadata.ls_provider).toBe("anthropic");
    expect(body.outputs.output).toBe("תשובה");
    expect(body.outputs.usage_metadata).toEqual({
      input_tokens: 100,
      output_tokens: 25,
      total_tokens: 125,
    });
    expect(body.error).toBeUndefined();
  });

  it("a failing call still throws and reports the error", async () => {
    vi.stubEnv("LANGSMITH_API_KEY", "lsv2_test");
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      trace("gen", { modelId: "m" }, async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.error).toContain("boom");
    expect(body.outputs).toBeUndefined();
  });

  it("a LangSmith outage never breaks the traced call", async () => {
    vi.stubEnv("LANGSMITH_API_KEY", "lsv2_test");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));
    const result = await trace("gen", { modelId: "m" }, async () => "עובד");
    expect(result).toBe("עובד");
  });
});
