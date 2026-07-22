import { generateText, generateObject, streamText } from "ai";
import { anthropic } from "@ai-sdk/anthropic";
import { z } from "zod";
import { trace } from "./trace";
import type { ChatTurn, Classify, TextGen } from "./models";

// Production implementations of the engine's model seams.
// Model ids passed here MUST come from resolveModels (models.ts) — the Fable gate lives there.
// NOTE: only this file (and scripts/) may import the AI SDK — engine code
// receives TextGen/Classify by injection and stays model-free.
//
// AI SDK drift note (ai@7.0.31): the `system` option on generateText /
// generateObject is deprecated in favor of `instructions`
// (node_modules/ai/dist/index.d.ts, type Prompt: "@deprecated Use
// `instructions` instead."). We pass `instructions` here; the TextGen /
// Classify seam types in models.ts keep the `system` field name unchanged.

export function makeGen(modelId: string): TextGen {
  return async ({ system, turns }) =>
    trace("gen", { modelId }, async (record) => {
      const { text, usage } = await generateText({
        model: anthropic(modelId),
        instructions: system,
        messages: turns.map((t) => ({ role: t.role, content: t.content })),
      });
      record?.({ input: { system, turns }, output: text, usage });
      return text;
    });
}

export function makeClassify(modelId: string): Classify {
  return async ({ system, message, labels }) =>
    trace("classify", { modelId }, async (record) => {
      const { object, usage } = await generateObject({
        model: anthropic(modelId),
        instructions: system,
        schema: z.object({ label: z.enum(labels as [string, ...string[]]) }),
        prompt: message,
      });
      record?.({ input: { system, message, labels }, output: object.label, usage });
      return object.label;
    });
}

/** Streaming variant of makeGen: same TextGen contract (resolves the full
 * text — the engine never sees partials), but tees text deltas to onDelta so
 * a route can forward them to the browser while the FSM waits for the whole
 * string. Deterministic engine replies never pass through here. */
export function makeStreamingGen(modelId: string, onDelta: (text: string) => void): TextGen {
  return async ({ system, turns }) =>
    trace("gen", { modelId }, async (record) => {
      const result = streamText({
        model: anthropic(modelId),
        instructions: system,
        messages: turns.map((t) => ({ role: t.role, content: t.content })),
      });
      for await (const delta of result.textStream) onDelta(delta);
      const [text, usage] = await Promise.all([result.text, result.usage]);
      record?.({ input: { system, turns }, output: text, usage });
      return text;
    });
}

export type { ChatTurn };
