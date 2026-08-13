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
  // The option index the student last picked WRONG on the pending teaching-quiz
  // MCQ; null when nothing is pending or after a correct answer. Situational
  // context (teacher v12) — lets side conversations reference what the student
  // actually picked. .nullable().default(null) keeps old persisted states
  // parsing cleanly.
  lastWrongIndex: z.number().int().min(0).nullable().default(null),
  // Review mode (student navigation, 2026-08-13): when the student jumps BACK
  // to an earlier concept, this holds the frontier conceptIndex to return to
  // once the review's check is answered. null = not reviewing. Review passes
  // skip the mission gate (the frontier already gated it).
  reviewReturnIndex: z.number().int().min(0).nullable().default(null),
});

export type SessionState = z.infer<typeof sessionStateSchema>;

export function initialState(): SessionState {
  return { phase: "teaching", conceptIndex: 0, mcqIndex: 0, examAnswers: [], warmupQueue: [], reteachCount: 0, missionAttempts: 0, lastWrongIndex: null, reviewReturnIndex: null };
}

export function parseState(json: unknown): SessionState {
  const parsed = sessionStateSchema.safeParse(json);
  return parsed.success ? parsed.data : initialState();
}
