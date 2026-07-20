import type { TextGen } from "../ai/models";
import type { Mcq, Unit } from "../content/schema";
import type { Effect } from "../progress";
import type { SessionState } from "./state";

const EXAMINER_SYSTEM = [
  "אתה בוחן עצמאי של AI Academy. אתה מקבל רק את שאלות המבחן ותשובות התלמיד — בלי היסטוריית שיחה.",
  "כתוב סקירה קצרה בעברית: מה התלמיד יודע טוב, ומה כדאי לחזור עליו. בלי ציונים (הם כבר חושבו), בלי נזיפות.",
].join("\n");

export function buildExam(unit: Unit): Mcq[] {
  return unit.concepts.map((concept, i) => concept.mcqs[i % concept.mcqs.length]);
}

function renderMcq(mcq: { stem: string; options: string[] }): string {
  const options = mcq.options.map((o, i) => `${i + 1}. ${o}`).join("\n");
  return `${mcq.stem}\n\n${options}`;
}

export async function examTurn(
  deps: { gen: TextGen },
  unit: Unit,
  exam: Mcq[],
  state: SessionState,
  answerIndex: number,
): Promise<{ state: SessionState; replies: string[]; effects: Effect[]; done: boolean }> {
  const answers = [...state.examAnswers, answerIndex];
  const nextIndex = state.mcqIndex + 1;

  if (nextIndex < exam.length) {
    return {
      state: { ...state, mcqIndex: nextIndex, examAnswers: answers },
      replies: [renderMcq(exam[nextIndex])],
      effects: [],
      done: false,
    };
  }

  // Grade deterministically.
  const results = exam.map((q, i) => ({ correct: answers[i] === q.correctIndex, index: i }));
  const correctCount = results.filter((r) => r.correct).length;
  const score = correctCount / exam.length;
  const passed = score >= unit.examPassThreshold;
  const failedConcepts = results.filter((r) => !r.correct).map((r) => unit.concepts[r.index]);

  // Fresh-context review: ONLY the exam Q&A goes to the model.
  const qaSummary = exam
    .map((q, i) => {
      const picked = q.options[answers[i]] ?? "(לא נענה)";
      const correct = q.options[q.correctIndex];
      return `שאלה: ${q.stem}\nתשובת התלמיד: ${picked}\nהתשובה הנכונה: ${correct}`;
    })
    .join("\n\n");
  const review = await deps.gen({
    system: EXAMINER_SYSTEM,
    turns: [{ role: "user", content: qaSummary }],
  });

  const headline = `**תוצאת המבחן: ${correctCount} מתוך ${exam.length}**`;
  const verdictLine = passed ? "עברת! היחידה הושלמה 🎉" : "עוד לא — נחזור על מה שפספסת וננסה שוב.";

  const effects: Effect[] = failedConcepts.map((c) => ({ kind: "debt_logged", conceptId: c.id }));
  effects.push({ kind: "exam_result", unitId: unit.id, score, passed, review });

  const firstFailedIndex = results.find((r) => !r.correct)?.index ?? 0;
  const nextState: SessionState = passed
    ? { ...state, phase: "unit_done", examAnswers: answers }
    : { ...state, phase: "quiz_offer", conceptIndex: firstFailedIndex, mcqIndex: 0, examAnswers: [] };

  return {
    state: nextState,
    replies: [`${headline}\n\n${verdictLine}`, review],
    effects,
    done: true,
  };
}
