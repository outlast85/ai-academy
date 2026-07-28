import { z } from "zod";

export const sessionStateSchema = z.object({
  phase: z.enum(["recap", "teaching", "quiz_offer", "quizzing", "mission", "unit_exam", "unit_done"]),
  conceptIndex: z.number().int().min(0),
  mcqIndex: z.number().int().min(0),
  examAnswers: z.array(z.number().int()),
  warmupQueue: z.array(z.string()),
  // How many times the CURRENT concept was re-taught (wrong answers +
  // confusion). Drives the reteach method ladder; resets on advance.
  // .default(0) keeps states persisted before this field parsing cleanly.
  reteachCount: z.number().int().min(0).default(0),
  // Failed evidence verifications on the CURRENT concept's mission; resets on
  // advance. The 3rd failure surfaces the skip path. Same .default(0) trick.
  missionAttempts: z.number().int().min(0).default(0),
});

export type SessionState = z.infer<typeof sessionStateSchema>;

export function initialState(): SessionState {
  return { phase: "teaching", conceptIndex: 0, mcqIndex: 0, examAnswers: [], warmupQueue: [], reteachCount: 0, missionAttempts: 0 };
}

export function parseState(json: unknown): SessionState {
  const parsed = sessionStateSchema.safeParse(json);
  return parsed.success ? parsed.data : initialState();
}
