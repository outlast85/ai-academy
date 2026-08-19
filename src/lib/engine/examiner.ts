import type { TextGen } from "../ai/models";
import type { Mcq, Unit } from "../content/schema";
import type { Effect } from "../progress";
import { buildReteachPrompt } from "./teacher";
import type { SessionState } from "./state";

const EXAMINER_SYSTEM = [
  "אתה בוחן עצמאי. אתה מקבל רק את שאלות המבחן ותשובות התלמיד — בלי היסטוריית שיחה.",
  "כתוב סקירה קצרה בעברית: מה התלמיד יודע טוב, ומה כדאי לחזור עליו. בלי ציונים (הם כבר חושבו), בלי נזיפות.",
].join("\n");

// v15 (testing model v2, owner 2026-08-19): the pass bar is 60% for every
// course. Content files still carry examPassThreshold (vestigial, kept for
// schema stability) — the engine deliberately ignores it.
export const PASS_BAR = 0.6;

export const RETAKE_OFFER = 'נעבור שוב על מה שפספסת, וכשתהיה מוכן לנסות את המבחן עוד פעם — כתוב "מוכן".';

/** Unit test: one question per concept. `draw` rotates which question each
 * concept contributes (v15) so a RETAKE is not the same paper — banks hold
 * 3-5 questions per concept. */
export function buildExam(unit: Unit, draw: number = 0): Mcq[] {
  return unit.concepts.map((concept, i) => concept.mcqs[(i + draw) % concept.mcqs.length]);
}

/** Course final (v15): one question per concept across ALL units, drawn from a
 * different bank slot than the unit tests' first sitting. Score + reteach —
 * no gate. */
export function buildCourseExam(units: Unit[]): { exam: Mcq[]; concepts: Unit["concepts"] } {
  const concepts = units.flatMap((u) => u.concepts);
  const exam = concepts.map((concept, i) => concept.mcqs[(i + 1) % concept.mcqs.length]);
  return { exam, concepts };
}

function renderMcq(mcq: { stem: string; options: string[] }): string {
  const options = mcq.options.map((o, i) => `${i + 1}. ${o}`).join("\n");
  return `${mcq.stem}\n\n${options}`;
}

/** Post-exam reteach (v15): every missed question gets ONE reteach bridged to
 * the wrong pick — full disclosure (the test is over), no retest. Sequential
 * on purpose: reteaches stream to the student in question order. */
async function reteachMisses(
  gen: TextGen,
  system: string,
  misses: Array<{ concept: { title: string; teachingNotes: string }; mcq: Mcq; picked: number }>,
): Promise<string[]> {
  const out: string[] = [];
  for (const m of misses) {
    out.push(
      await gen({
        system,
        turns: [{ role: "user", content: buildReteachPrompt(m.concept, m.mcq, m.picked, 1) }],
      }),
    );
  }
  return out;
}

async function gradeAndReview(
  gen: TextGen,
  exam: Mcq[],
  answers: number[],
): Promise<{ correctCount: number; review: string; missIndexes: number[] }> {
  const missIndexes = exam.map((q, i) => (answers[i] === q.correctIndex ? -1 : i)).filter((i) => i >= 0);
  const qaSummary = exam
    .map((q, i) => {
      const picked = q.options[answers[i]] ?? "(לא נענה)";
      const correct = q.options[q.correctIndex];
      return `שאלה: ${q.stem}\nתשובת התלמיד: ${picked}\nהתשובה הנכונה: ${correct}`;
    })
    .join("\n\n");
  const review = await gen({ system: EXAMINER_SYSTEM, turns: [{ role: "user", content: qaSummary }] });
  return { correctCount: exam.length - missIndexes.length, review, missIndexes };
}

export async function examTurn(
  deps: { gen: TextGen },
  unit: Unit,
  exam: Mcq[],
  state: SessionState,
  answerIndex: number,
  tutorSystem: string,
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

  const { correctCount, review, missIndexes } = await gradeAndReview(deps.gen, exam, answers);
  const score = correctCount / exam.length;
  const passed = score >= PASS_BAR;
  const misses = missIndexes.map((i) => ({ concept: unit.concepts[i], mcq: exam[i], picked: answers[i] }));

  const headline = `**תוצאת המבחן: ${correctCount} מתוך ${exam.length}**`;
  const verdictLine = passed
    ? missIndexes.length > 0
      ? "עברת! היחידה הושלמה 🎉 לפני שממשיכים — נעבור יחד על מה שפספסת."
      : "עברת! היחידה הושלמה 🎉"
    : "עוד לא — נעבור יחד על מה שפספסת, ואז ננסה את המבחן שוב.";

  // v15: misses are retaught (no retest per question); debt feeds warm-ups.
  const reteaches = await reteachMisses(deps.gen, tutorSystem, misses);

  const effects: Effect[] = misses.map((m) => ({ kind: "debt_logged", conceptId: m.concept.id }));
  effects.push({ kind: "exam_result", unitId: unit.id, score, passed, review });

  // Pass: unit done (route advances to the next unit). Fail: back to the
  // exam-offer position with a fresh draw queued — the reteaches above are the
  // remediation; the retake starts on the student's consent.
  const nextState: SessionState = passed
    ? { ...state, phase: "unit_done", examAnswers: answers }
    : {
        ...state,
        phase: "quiz_offer",
        conceptIndex: unit.concepts.length,
        mcqIndex: 0,
        examAnswers: [],
        examDraw: state.examDraw + 1,
      };

  const replies = [`${headline}\n\n${verdictLine}`, review, ...reteaches];
  if (!passed) replies.push(RETAKE_OFFER);

  return { state: nextState, replies, effects, done: true };
}

/** Course final turn (v15): same mechanics as a unit exam, but graded with NO
 * gate — the score is shown, misses are retaught, and the course completes
 * regardless. The result row is stored under the "__course__" sentinel. */
export const COURSE_FINAL_UNIT_ID = "__course__";

export async function courseExamTurn(
  deps: { gen: TextGen },
  concepts: Array<{ id: string; title: string; teachingNotes: string }>,
  exam: Mcq[],
  state: SessionState,
  answerIndex: number,
  tutorSystem: string,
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

  const { correctCount, review, missIndexes } = await gradeAndReview(deps.gen, exam, answers);
  const score = correctCount / exam.length;
  const misses = missIndexes.map((i) => ({ concept: concepts[i], mcq: exam[i], picked: answers[i] }));
  const reteaches = await reteachMisses(deps.gen, tutorSystem, misses);

  const headline = `**תוצאת המבחן המסכם: ${correctCount} מתוך ${exam.length}**`;
  const closing =
    missIndexes.length > 0
      ? "סיימת את הקורס! 🎉 לפני שנפרדים — נעבור יחד על מה שפספסת."
      : "סיימת את הקורס בשלמות! 🎉";

  const effects: Effect[] = misses.map((m) => ({ kind: "debt_logged", conceptId: m.concept.id }));
  // No gate: the final always records as passed — it marks "final taken".
  effects.push({ kind: "exam_result", unitId: COURSE_FINAL_UNIT_ID, score, passed: true, review });

  return {
    state: { ...state, phase: "unit_done", examAnswers: answers },
    replies: [`${headline}\n\n${closing}`, review, ...reteaches],
    effects,
    done: true,
  };
}
