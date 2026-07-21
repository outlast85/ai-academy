import type { Classify } from "../ai/models";
import type { SessionState } from "./state";

export type Intent =
  | "quiz_consent"
  | "mcq_answer"
  | "question"
  | "confused"
  | "whats_next"
  | "offtopic";

const INTENT_LABELS = ["quiz_consent", "question", "confused", "whats_next", "offtopic"] as const;

const HEBREW_LETTERS = ["א", "ב", "ג", "ד"];
const CONSENT_WORDS = new Set(["כן", "מוכן", "מוכנה", "בדיקה", "יאללה", "קדימה"]);
const NEXT_WORDS = new Set(["מה הלאה", "הלאה", "דלג", "תדלג", "נמשיך"]);

const ROUTER_SYSTEM = [
  "אתה מסווג הודעות של תלמיד בשיעור. החזר בדיוק תווית אחת:",
  "quiz_consent — התלמיד מוכן לשאלת בדיקה.",
  "question — התלמיד שואל שאלה על החומר.",
  "confused — התלמיד מבולבל ורוצה הסבר מחדש.",
  "whats_next — התלמיד רוצה לדלג או להתקדם.",
  "offtopic — לא קשור לשיעור.",
].join("\n");

export async function routeMessage(
  deps: { classify: Classify },
  state: SessionState,
  message: string,
  optionCount: number,
): Promise<{ intent: Intent; answerIndex?: number }> {
  const text = message.trim().replace(/[?؟!.]+$/, "");

  if (state.phase === "quizzing" || state.phase === "unit_exam" || state.phase === "recap") {
    const num = Number.parseInt(text, 10);
    if (!Number.isNaN(num) && num >= 1 && num <= optionCount) {
      return { intent: "mcq_answer", answerIndex: num - 1 };
    }
    const letterIndex = HEBREW_LETTERS.indexOf(text);
    if (letterIndex >= 0 && letterIndex < optionCount) {
      return { intent: "mcq_answer", answerIndex: letterIndex };
    }
  }

  if (CONSENT_WORDS.has(text)) return { intent: "quiz_consent" };
  if (NEXT_WORDS.has(text)) return { intent: "whats_next" };

  const label = await deps.classify({ system: ROUTER_SYSTEM, message, labels: INTENT_LABELS });
  return { intent: label as Intent };
}
