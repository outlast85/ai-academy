import type { TextGen, Classify } from "../ai/models";
import type { Unit, Mcq } from "../content/schema";
import type { Effect } from "../progress";
import { QUIZ_OFFER, buildAnswerPrompt, buildReteachPrompt, buildTeachPrompt, buildTutorSystem } from "./teacher";
import { examTurn } from "./examiner";
import { routeMessage } from "./router";
import type { SessionState } from "./state";

export type TutorCtx = {
  courseTitle: string;
  courseSlug: string;
  certPrep: boolean;
  unit: Unit;
  studentBackground?: string;
  exam?: Array<{ stem: string; options: string[] }>;
};

export type TutorDeps = { gen: TextGen; classify: Classify };

export type TurnResult = { state: SessionState; replies: string[]; effects: Effect[] };

const EXAM_OFFER = "סיימנו את כל המושגים ביחידה! מוכן למבחן היחידה?";

function currentConcept(ctx: TutorCtx, state: SessionState) {
  return ctx.unit.concepts[state.conceptIndex];
}

function currentMcq(ctx: TutorCtx, state: SessionState): Mcq {
  const concept = currentConcept(ctx, state);
  return concept.mcqs[Math.min(state.mcqIndex, concept.mcqs.length - 1)];
}

function renderMcq(mcq: { stem: string; options: string[] }): string {
  const options = mcq.options.map((o, i) => `${i + 1}. ${o}`).join("\n");
  return `${mcq.stem}\n\n${options}`;
}

function system(ctx: TutorCtx): string {
  return buildTutorSystem({
    courseTitle: ctx.courseTitle,
    certPrep: ctx.certPrep,
    studentBackground: ctx.studentBackground,
  });
}

async function teachConcept(deps: TutorDeps, ctx: TutorCtx, state: SessionState): Promise<string> {
  const concept = currentConcept(ctx, state);
  const text = await deps.gen({
    system: system(ctx),
    turns: [{ role: "user", content: buildTeachPrompt(concept) }],
  });
  return `${text}\n\n${QUIZ_OFFER}`;
}

export async function startTurn(deps: TutorDeps, ctx: TutorCtx, state: SessionState): Promise<TurnResult> {
  const reply = await teachConcept(deps, ctx, state);
  return { state: { ...state, phase: "quiz_offer" }, replies: [reply], effects: [] };
}

async function advanceAfterConcept(
  deps: TutorDeps,
  ctx: TutorCtx,
  state: SessionState,
): Promise<{ state: SessionState; reply: string }> {
  const nextIndex = state.conceptIndex + 1;
  const next: SessionState = { ...state, conceptIndex: nextIndex, mcqIndex: 0, phase: "quiz_offer" };
  if (nextIndex >= ctx.unit.concepts.length) {
    return { state: next, reply: EXAM_OFFER };
  }
  const reply = await teachConcept(deps, ctx, next);
  return { state: next, reply };
}

export async function studentTurn(
  deps: TutorDeps,
  ctx: TutorCtx,
  state: SessionState,
  message: string,
): Promise<TurnResult> {
  const atExamOffer = state.conceptIndex >= ctx.unit.concepts.length;
  const optionCount =
    state.phase === "unit_exam"
      ? ctx.exam?.[state.mcqIndex]?.options.length ?? 0
      : atExamOffer
        ? 0
        : currentMcq(ctx, state).options.length;

  const routed = await routeMessage({ classify: deps.classify }, state, message, optionCount);
  const concept = atExamOffer ? undefined : currentConcept(ctx, state);

  switch (routed.intent) {
    case "quiz_consent": {
      if (atExamOffer) {
        const first = ctx.exam?.[0];
        if (!first) {
          // No exam supplied: stay at the offer instead of entering an unanswerable unit_exam.
          return { state, replies: [EXAM_OFFER], effects: [] };
        }
        return {
          state: { ...state, phase: "unit_exam", mcqIndex: 0, examAnswers: [] },
          replies: [`מתחילים את מבחן היחידה. בהצלחה!\n\n${renderMcq(first)}`],
          effects: [],
        };
      }
      return {
        state: { ...state, phase: "quizzing" },
        replies: [renderMcq(currentMcq(ctx, state))],
        effects: [],
      };
    }

    case "mcq_answer": {
      if (state.phase !== "quizzing" || !concept) break;
      const mcq = currentMcq(ctx, state);
      const picked = mcq.options[routed.answerIndex ?? -1] ?? "";
      if (routed.answerIndex === mcq.correctIndex) {
        const review = `**הציון שלך: 1 מתוך 1**\n\nבחרת: "${picked}" → ✅ נכון. ${mcq.why}`;
        const adv = await advanceAfterConcept(deps, ctx, state);
        return {
          state: adv.state,
          replies: [review, adv.reply],
          effects: [
            { kind: "concept_passed", conceptId: concept.id },
            { kind: "debt_cleared", conceptId: concept.id },
          ],
        };
      }
      const correct = mcq.options[mcq.correctIndex];
      const review = `**הציון שלך: 0 מתוך 1**\n\nבחרת: "${picked}" → ❌. התשובה הנכונה: "${correct}". ${mcq.why}`;
      const reteach = await deps.gen({
        system: system(ctx),
        turns: [{ role: "user", content: buildReteachPrompt(concept, picked) }],
      });
      return {
        state,
        replies: [review, reteach, renderMcq(mcq)],
        effects: [{ kind: "concept_failed", conceptId: concept.id }],
      };
    }

    case "question": {
      const target = concept ?? ctx.unit.concepts[ctx.unit.concepts.length - 1];
      const answer = await deps.gen({
        system: system(ctx),
        turns: [{ role: "user", content: buildAnswerPrompt(target, message) }],
      });
      return { state, replies: [answer], effects: [] };
    }

    case "confused": {
      const target = concept ?? ctx.unit.concepts[ctx.unit.concepts.length - 1];
      const reteach = await deps.gen({
        system: system(ctx),
        turns: [{ role: "user", content: buildReteachPrompt(target, "לא הבנתי") }],
      });
      const phase = state.phase === "teaching" ? "quiz_offer" : state.phase;
      return { state: { ...state, phase }, replies: [reteach], effects: [] };
    }

    case "whats_next": {
      if (!concept) break;
      const adv = await advanceAfterConcept(deps, ctx, state);
      return {
        state: adv.state,
        replies: [`אין בעיה — רשמתי לחזור על זה בהמשך.\n\n${adv.reply}`],
        effects: [{ kind: "debt_logged", conceptId: concept.id }],
      };
    }

    case "offtopic": {
      const title = concept?.title ?? ctx.unit.title;
      return {
        state,
        replies: [`בוא נחזור לשיעור 🙂 אנחנו באמצע "${title}".`],
        effects: [],
      };
    }
  }

  // Fallback: treat as a question about the current material.
  const target = concept ?? ctx.unit.concepts[ctx.unit.concepts.length - 1];
  const answer = await deps.gen({
    system: system(ctx),
    turns: [{ role: "user", content: buildAnswerPrompt(target, message) }],
  });
  return { state, replies: [answer], effects: [] };
}

/** Single entry point for 2B routes. NOTE: studentTurn alone does NOT drive
 * unit_exam — this facade dispatches exam answers to examTurn. */
export async function handleTurn(
  deps: TutorDeps,
  ctx: TutorCtx,
  exam: Mcq[],
  state: SessionState,
  message: string,
): Promise<TurnResult & { done?: boolean }> {
  if (state.phase === "unit_exam") {
    const routed = await routeMessage(
      { classify: deps.classify },
      state,
      message,
      exam[state.mcqIndex]?.options.length ?? 0,
    );
    if (routed.intent === "mcq_answer" && routed.answerIndex !== undefined) {
      return examTurn({ gen: deps.gen }, ctx.unit, exam, state, routed.answerIndex);
    }
    // Non-answer during an exam: answer briefly, don't advance the exam.
    return studentTurn(deps, ctx, state, message);
  }
  return studentTurn(deps, { ...ctx, exam }, state, message);
}
