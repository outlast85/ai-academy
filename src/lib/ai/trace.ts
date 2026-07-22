// LangSmith tracing via plain REST — deliberately no SDK dependency (version
// drift risk, house no-third-party rule). Env-gated: without LANGSMITH_API_KEY
// every call is a pure pass-through, which is also why the test suite needs no
// network. Sending is fire-and-forget: tracing must never slow or crash a turn.

const LANGSMITH_URL = "https://api.smith.langchain.com/runs";

export type TraceUsage = {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  // older AI SDK naming — mapped if present
  promptTokens?: number;
  completionTokens?: number;
};

export type TraceRecorder = (data: {
  input?: unknown;
  output?: unknown;
  usage?: TraceUsage;
}) => void;

export async function trace<T>(
  name: string,
  meta: Record<string, unknown>,
  fn: (record?: TraceRecorder) => Promise<T>,
): Promise<T> {
  const apiKey = process.env.LANGSMITH_API_KEY;
  if (!apiKey) return fn();

  const startTime = new Date().toISOString();
  const recorded: { input?: unknown; output?: unknown; usage?: TraceUsage } = {};
  const record: TraceRecorder = (data) => Object.assign(recorded, data);

  try {
    const result = await fn(record);
    send(apiKey, name, meta, startTime, recorded, undefined, result);
    return result;
  } catch (err) {
    send(apiKey, name, meta, startTime, recorded, String(err));
    throw err;
  }
}

function send(
  apiKey: string,
  name: string,
  meta: Record<string, unknown>,
  startTime: string,
  recorded: { input?: unknown; output?: unknown; usage?: TraceUsage },
  error?: string,
  result?: unknown,
) {
  const u = recorded.usage;
  const usage = u
    ? {
        input_tokens: u.inputTokens ?? u.promptTokens ?? 0,
        output_tokens: u.outputTokens ?? u.completionTokens ?? 0,
        total_tokens:
          u.totalTokens ??
          (u.inputTokens ?? u.promptTokens ?? 0) + (u.outputTokens ?? u.completionTokens ?? 0),
      }
    : undefined;

  const run = {
    id: crypto.randomUUID(),
    name,
    run_type: "llm",
    start_time: startTime,
    end_time: new Date().toISOString(),
    session_name: process.env.LANGSMITH_PROJECT ?? "ai-academy",
    inputs: recorded.input !== undefined ? { input: recorded.input } : {},
    outputs:
      error === undefined
        ? {
            output: recorded.output ?? (typeof result === "string" ? result : undefined),
            ...(usage ? { usage_metadata: usage } : {}),
          }
        : undefined,
    error,
    extra: {
      metadata: {
        ...meta,
        // ls_model_name + ls_provider are what LangSmith's automatic
        // cost calculation reads (together with usage_metadata).
        ls_model_name: meta.modelId,
        ls_provider: "anthropic",
      },
    },
  };

  // Org-scoped keys need the workspace spelled out — without x-tenant-id
  // LangSmith answers 403 (learned the hard way against the live API).
  const workspaceId = process.env.LANGSMITH_WORKSPACE_ID;
  void fetch(LANGSMITH_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      ...(workspaceId ? { "x-tenant-id": workspaceId } : {}),
    },
    body: JSON.stringify(run),
  }).catch(() => {
    // tracing is best-effort by design — a LangSmith outage must not surface
  });
}
