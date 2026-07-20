import { z } from "zod";

export const sessionStateSchema = z.object({
  phase: z.enum(["recap", "teaching", "quiz_offer", "quizzing", "unit_exam", "unit_done"]),
  conceptIndex: z.number().int().min(0),
  mcqIndex: z.number().int().min(0),
  examAnswers: z.array(z.number().int()),
  warmupQueue: z.array(z.string()),
});

export type SessionState = z.infer<typeof sessionStateSchema>;

export function initialState(): SessionState {
  return { phase: "teaching", conceptIndex: 0, mcqIndex: 0, examAnswers: [], warmupQueue: [] };
}

export function parseState(json: unknown): SessionState {
  const parsed = sessionStateSchema.safeParse(json);
  return parsed.success ? parsed.data : initialState();
}
