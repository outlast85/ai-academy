import type { Classify } from "../ai/models";
import type { SessionState } from "./state";

export type Intent =
  | "quiz_consent"
  | "mcq_answer"
  | "question"
  | "confused"
  | "whats_next"
  | "restart_concept"
  | "offtopic";

const INTENT_LABELS = ["quiz_consent", "question", "confused", "whats_next", "offtopic"] as const;

const HEBREW_LETTERS = ["א", "ב", "ג", "ד"];
const CONSENT_WORDS = new Set(["כן", "מוכן", "מוכנה", "בדיקה", "יאללה", "קדימה"]);
const NEXT_WORDS = new Set(["מה הלאה", "הלאה", "דלג", "תדלג", "נמשיך"]);
// Restart the CURRENT lesson from scratch (owner feature 2026-08-13).
// Deterministic-only — not a classifier label: exact phrases, no model cost.
// «הסבר שוב»-style phrasings stay with the classifier's "confused" (reteach
// ladder = a different method); restart means the canonical lesson again.
const RESTART_WORDS = new Set(["מהתחלה", "מההתחלה", "התחל מחדש", "תתחיל מחדש", "תסביר מהתחלה", "תסביר מההתחלה", "עוד פעם מהתחלה"]);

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

  if (
    state.phase === "quizzing" ||
    state.phase === "unit_exam" ||
    state.phase === "course_exam" ||
    state.phase === "recap"
  ) {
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
  if (RESTART_WORDS.has(text)) return { intent: "restart_concept" };

  const label = await deps.classify({ system: ROUTER_SYSTEM, message, labels: INTENT_LABELS });
  return { intent: label as Intent };
}
