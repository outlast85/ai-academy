import type { TextGen, Classify } from "../ai/models";
import type { Unit, Mcq, Mission } from "../content/schema";
import type { Effect } from "../progress";
import {
  buildAnswerPrompt,
  buildClarifyQuestionPrompt,
  buildConfusedReteachPrompt,
  buildReteachPrompt,
  buildTeachPrompt,
  buildTutorSystem,
  renderExamQuizSituation,
  renderMediaMarker,
  renderTeachingQuizSituation,
} from "./teacher";
import { examTurn } from "./examiner";
import { routeMessage } from "./router";
import { verifyEvidence } from "./verifier";
import type { SessionState } from "./state";

export type TutorCtx = {
  courseTitle: string;
  courseSlug: string;
  certPrep: boolean;
  unit: Unit;
  exam?: Array<{ stem: string; options: string[] }>;
};

// verifierGen: NON-streaming gen for the mission verifier. The route's `gen`
// streams every delta to the student's preview bubble — the verifier's raw
// PASS/FAIL reply must never take that path (it leaks the verdict contract).
// Optional with a fallback so fake-injected tests stay small; the real route
// always provides it.
export type TutorDeps = { gen: TextGen; classify: Classify; verifierGen?: TextGen };

export type TurnResult = { state: SessionState; replies: string[]; effects: Effect[] };

const EXAM_OFFER = "סיימנו את כל המושגים ביחידה! מוכן למבחן היחידה?";

const MISSION_PASS_HEAD = "**המשימה הושלמה ✅**";
const MISSION_FAIL_HEAD = "**המשימה עוד לא הושלמה ❌**";
const MISSION_SKIP_HINT = 'אפשר לנסות שוב, או לכתוב "נמשיך" — ארשום לחזור על המושג הזה בהמשך.';
const MISSION_SKIPPED = "אין בעיה — רשמתי לחזור על המושג הזה בהמשך.";
const MISSION_FORMAT_LINE = "הדבק כאן את הפלט: שורה עם ``` לפני הפלט, ושורה עם ``` אחריו.";

/** Deterministic mission brief — engine-rendered like renderMcq, the model
 * never writes it. The task text itself carries the exact evidence format. */
function renderMission(mission: Mission): string {
  return [`🛠️ **משימה — ${mission.tool}**`, mission.task, mission.evidencePrompt].join("\n\n");
}

/** Shown on any non-evidence, non-question turn — always includes the way out,
 * so a student who can't do the mission is never left guessing the skip word. */
function missionEvidenceReminder(mission: Mission): string {
  return [`כשסיימת את המשימה — ${MISSION_FORMAT_LINE}`, mission.evidencePrompt, MISSION_SKIP_HINT].join("\n\n");
}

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

/** The question the student still owes an answer to. Re-shown deterministically
 * after any side conversation (question/confusion) so the model never has to
 * improvise a hand-back — improvised ones confused a live student
 * («מה היה הספק שלך?», teacher v12, 2026-08-13). */
function pendingQuestion(ctx: TutorCtx, state: SessionState): string | null {
  if (state.phase === "quizzing" && state.conceptIndex < ctx.unit.concepts.length) {
    return renderMcq(currentMcq(ctx, state));
  }
  if (state.phase === "unit_exam") {
    const mcq = ctx.exam?.[state.mcqIndex];
    if (mcq) return renderMcq(mcq);
  }
  return null;
}

/** Situational context for the model during side conversations — the open
 * question, its options, and (teaching quiz only) the student's last wrong
 * pick. Exam situations withhold the correct answer (v12); teaching-quiz
 * situations withhold it too until the first wrong attempt (v14). */
function situationFor(ctx: TutorCtx, state: SessionState): string | undefined {
  if (state.phase === "quizzing" && state.conceptIndex < ctx.unit.concepts.length) {
    return renderTeachingQuizSituation(currentMcq(ctx, state), state.lastWrongIndex);
  }
  if (state.phase === "unit_exam") {
    const mcq = ctx.exam?.[state.mcqIndex];
    if (mcq) return renderExamQuizSituation(mcq);
  }
  return undefined;
}

function system(ctx: TutorCtx): string {
  return buildTutorSystem({
    courseTitle: ctx.courseTitle,
    certPrep: ctx.certPrep,
  });
}

async function teachConcept(deps: TutorDeps, ctx: TutorCtx, state: SessionState): Promise<string> {
  const concept = currentConcept(ctx, state);
  const text = await deps.gen({
    system: system(ctx),
    turns: [{ role: "user", content: buildTeachPrompt(concept) }],
  });
  // The concept's media (diagram or lesson video) trails the lesson text; the
  // check question follows as its own reply (see teachAndCheck).
  const media = concept.media ? `\n\n${renderMediaMarker(concept.media)}` : "";
  return `${text}${media}`;
}

/** Teach the current concept and immediately pose its check — no consent gate
 * (teacher v13, owner rule). The lesson and the question are separate replies
 * (separate chat bubbles); the session lands directly in "quizzing". */
async function teachAndCheck(
  deps: TutorDeps,
  ctx: TutorCtx,
  state: SessionState,
): Promise<{ state: SessionState; replies: string[] }> {
  const quizzing: SessionState = { ...state, phase: "quizzing" };
  const lesson = await teachConcept(deps, ctx, quizzing);
  return { state: quizzing, replies: [lesson, renderMcq(currentMcq(ctx, quizzing))] };
}

const REVIEW_RETURN = "סיימנו את החזרה — ממשיכים מאיפה שהיינו! 🙂";
const REVIEW_SKIPPED = "אין בעיה — חוזרים לאיפה שהיינו.";

/** Ends a review detour: back at the frontier concept (re-taught as a quick
 * refresher) or the exam offer when the frontier sits past the last concept. */
async function returnToFrontier(
  deps: TutorDeps,
  ctx: TutorCtx,
  state: SessionState,
): Promise<{ state: SessionState; replies: string[] }> {
  const frontier: SessionState = {
    ...state,
    conceptIndex: state.reviewReturnIndex ?? state.conceptIndex,
    reviewReturnIndex: null,
    mcqIndex: 0,
    reteachCount: 0,
    missionAttempts: 0,
    lastWrongIndex: null,
  };
  if (frontier.conceptIndex >= ctx.unit.concepts.length) {
    return { state: { ...frontier, phase: "quiz_offer" }, replies: [EXAM_OFFER] };
  }
  return teachAndCheck(deps, ctx, frontier);
}

/** Student navigation (owner feature 2026-08-13): jump BACK to an earlier
 * concept for review. The route validates the target server-side (must sit
 * strictly before the frontier); the engine records where to return and
 * re-teaches the target. Jumping while already reviewing keeps the ORIGINAL
 * frontier. */
export async function gotoConcept(
  deps: TutorDeps,
  ctx: TutorCtx,
  state: SessionState,
  targetIndex: number,
): Promise<TurnResult> {
  const frontier = state.reviewReturnIndex ?? state.conceptIndex;
  const taught = await teachAndCheck(deps, ctx, {
    ...state,
    conceptIndex: targetIndex,
    reviewReturnIndex: frontier,
    mcqIndex: 0,
    reteachCount: 0,
    missionAttempts: 0,
    lastWrongIndex: null,
  });
  const title = ctx.unit.concepts[targetIndex].title;
  return {
    state: taught.state,
    replies: [`⏪ חוזרים למושג «${title}» לרענון.`, ...taught.replies],
    effects: [],
  };
}

export async function startTurn(deps: TutorDeps, ctx: TutorCtx, state: SessionState): Promise<TurnResult> {
  const taught = await teachAndCheck(deps, ctx, state);
  return { state: taught.state, replies: taught.replies, effects: [] };
}

const WARMUP_INTRO = "לפני שממשיכים — חימום קצר על מה שכבר עברנו:";
const WARMUP_DONE = "החימום הושלם! ממשיכים מאיפה שעצרנו.";
const EXAM_MIDWAY = "אנחנו באמצע המבחן — בחר תשובה במספר 🙂";

/** Entry into the welcome-back flow. Pure: the route calls buildRecap first,
 * then hands its reply + queue here. Only queue ids that exist in this unit
 * survive; an empty (or fully-filtered) queue means no warm-up phase. */
export function beginRecap(
  ctx: TutorCtx,
  state: SessionState,
  recapReply: string,
  warmupQueue: string[],
): TurnResult {
  const queue = warmupQueue.filter((id) => ctx.unit.concepts.some((c) => c.id === id));
  if (queue.length === 0) {
    return { state, replies: [recapReply], effects: [] };
  }
  const first = ctx.unit.concepts.find((c) => c.id === queue[0])!;
  return {
    state: { ...state, phase: "recap", warmupQueue: queue },
    replies: [recapReply, `${WARMUP_INTRO}\n\n${renderMcq(first.mcqs[0])}`],
    effects: [],
  };
}

async function resumeAfterWarmup(
  deps: TutorDeps,
  ctx: TutorCtx,
  state: SessionState,
): Promise<{ state: SessionState; replies: string[] }> {
  const cleared: SessionState = { ...state, phase: "quiz_offer", warmupQueue: [] };
  if (cleared.conceptIndex >= ctx.unit.concepts.length) {
    return { state: cleared, replies: [EXAM_OFFER] };
  }
  return teachAndCheck(deps, ctx, cleared);
}

async function warmupTurn(
  deps: TutorDeps,
  ctx: TutorCtx,
  state: SessionState,
  message: string,
): Promise<TurnResult> {
  // beginRecap filtered the queue against this unit, so the concept exists.
  const concept = ctx.unit.concepts.find((c) => c.id === state.warmupQueue[0])!;
  const mcq = concept.mcqs[0];
  const routed = await routeMessage({ classify: deps.classify }, state, message, mcq.options.length);

  if (routed.intent !== "mcq_answer" || routed.answerIndex === undefined) {
    // Not an answer: respond briefly from the warm-up concept, keep the MCQ pending.
    // Warm-up answers are single-shot (no reteach), so no last-wrong pick exists.
    const answer = await deps.gen({
      system: system(ctx),
      turns: [{ role: "user", content: buildAnswerPrompt(concept, message, renderTeachingQuizSituation(mcq, null)) }],
    });
    return { state, replies: [answer, renderMcq(mcq)], effects: [] };
  }

  const picked = mcq.options[routed.answerIndex] ?? "";
  const correct = routed.answerIndex === mcq.correctIndex;
  const review = correct
    ? `**הציון שלך: 1 מתוך 1**\n\nבחרת: "${picked}" → ✅ נכון. ${mcq.why}`
    : `**הציון שלך: 0 מתוך 1**\n\nבחרת: "${picked}" → ❌. התשובה הנכונה: "${mcq.options[mcq.correctIndex]}". ${mcq.why}`;
  const effects: Effect[] = correct
    ? [
        { kind: "concept_passed", conceptId: concept.id },
        { kind: "debt_cleared", conceptId: concept.id },
      ]
    : [
        { kind: "concept_failed", conceptId: concept.id },
        { kind: "debt_logged", conceptId: concept.id },
      ];

  const rest = state.warmupQueue.slice(1);
  if (rest.length > 0) {
    const next = ctx.unit.concepts.find((c) => c.id === rest[0])!;
    return {
      state: { ...state, warmupQueue: rest },
      replies: [review, renderMcq(next.mcqs[0])],
      effects,
    };
  }
  const resumed = await resumeAfterWarmup(deps, ctx, { ...state, warmupQueue: rest });
  return {
    state: resumed.state,
    replies: [review, `${WARMUP_DONE}\n\n${resumed.replies[0]}`, ...resumed.replies.slice(1)],
    effects,
  };
}

/** A message in mission phase is evidence if it carries a fenced block (the
 * taught format) — or is long enough to be a paste from a real tool. Everything
 * shorter routes through the classifier like a normal turn. */
function looksLikeEvidence(message: string): boolean {
  return message.includes("```") || message.trim().length >= 200;
}

async function missionTurn(
  deps: TutorDeps,
  ctx: TutorCtx,
  state: SessionState,
  message: string,
): Promise<TurnResult> {
  const concept = currentConcept(ctx, state);
  const mission = concept?.mission;
  if (!concept || !mission) {
    // Defensive: mission phase without a mission (content edited mid-session) —
    // recover as a normal quiz_offer turn instead of trapping the student.
    return studentTurn(deps, ctx, { ...state, phase: "quiz_offer" }, message);
  }

  if (looksLikeEvidence(message)) {
    const verdict = await verifyEvidence({ gen: deps.verifierGen ?? deps.gen }, mission, { kind: "text", content: message });
    if (verdict.passed) {
      const adv = await advanceAfterConcept(deps, ctx, state);
      return {
        state: adv.state,
        replies: [`${MISSION_PASS_HEAD}\n\n${verdict.feedback}`, ...adv.replies],
        effects: [{ kind: "mission_passed", conceptId: concept.id }],
      };
    }
    const attempts = state.missionAttempts + 1;
    const skipHint = attempts >= 3 ? `\n\n${MISSION_SKIP_HINT}` : "";
    // The format line makes a false-positive (long question graded as
    // evidence) self-explaining instead of a confusing rejection.
    return {
      state: { ...state, missionAttempts: attempts },
      replies: [`${MISSION_FAIL_HEAD}\n\n${verdict.feedback}\n\n${MISSION_FORMAT_LINE}${skipHint}`],
      effects: [{ kind: "mission_failed", conceptId: concept.id }],
    };
  }

  const routed = await routeMessage({ classify: deps.classify }, state, message, 0);
  switch (routed.intent) {
    case "whats_next": {
      const adv = await advanceAfterConcept(deps, ctx, state);
      return {
        state: adv.state,
        replies: [`${MISSION_SKIPPED}\n\n${adv.replies[0]}`, ...adv.replies.slice(1)],
        effects: [
          { kind: "mission_skipped", conceptId: concept.id },
          { kind: "debt_logged", conceptId: concept.id },
        ],
      };
    }
    case "confused":
    case "restart_concept": // mid-mission, "restart" re-anchors on the mission brief
      return { state, replies: [renderMission(mission)], effects: [] };
    case "question": {
      // The mission task joins the allowed material — teacher rule 4 (only
      // supplied facts) would otherwise make mission questions unanswerable.
      const material = {
        title: concept.title,
        teachingNotes: `${concept.teachingNotes}\n\nהמשימה הנוכחית של התלמיד:\n${mission.task}`,
      };
      const answer = await deps.gen({
        system: system(ctx),
        turns: [{ role: "user", content: buildAnswerPrompt(material, message) }],
      });
      return { state, replies: [answer, mission.evidencePrompt], effects: [] };
    }
    default:
      // Consent words, off-topic, stray numbers: point back to the evidence.
      return { state, replies: [missionEvidenceReminder(mission)], effects: [] };
  }
}

async function advanceAfterConcept(
  deps: TutorDeps,
  ctx: TutorCtx,
  state: SessionState,
): Promise<{ state: SessionState; replies: string[] }> {
  const nextIndex = state.conceptIndex + 1;
  const next: SessionState = { ...state, conceptIndex: nextIndex, mcqIndex: 0, phase: "quiz_offer", reteachCount: 0, missionAttempts: 0, lastWrongIndex: null };
  if (nextIndex >= ctx.unit.concepts.length) {
    // The unit-exam offer stays consent-gated — v13 removed only the
    // per-concept check gate.
    return { state: next, replies: [EXAM_OFFER] };
  }
  return teachAndCheck(deps, ctx, next);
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
          state: { ...state, phase: "unit_exam", mcqIndex: 0, examAnswers: [], lastWrongIndex: null },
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
        const effects: Effect[] = [
          { kind: "concept_passed", conceptId: concept.id },
          { kind: "debt_cleared", conceptId: concept.id },
        ];
        // Review detour answered — return to the frontier. The mission gate is
        // NOT re-run here: the original pass already gated it, and a review
        // pass legitimately clears this concept's debt.
        if (state.reviewReturnIndex !== null) {
          const back = await returnToFrontier(deps, ctx, state);
          return {
            state: back.state,
            replies: [`${review}\n\n${REVIEW_RETURN}`, ...back.replies],
            effects,
          };
        }
        // Understanding verified — if the concept carries a mission, hands-on
        // work gates the advance (evidence over self-report, spec 2026-07-29).
        if (concept.mission) {
          return {
            state: { ...state, phase: "mission", missionAttempts: 0, lastWrongIndex: null },
            replies: [review, renderMission(concept.mission)],
            effects,
          };
        }
        const adv = await advanceAfterConcept(deps, ctx, state);
        return { state: adv.state, replies: [review, ...adv.replies], effects };
      }
      const correct = mcq.options[mcq.correctIndex];
      const review = `**הציון שלך: 0 מתוך 1**\n\nבחרת: "${picked}" → ❌. התשובה הנכונה: "${correct}". ${mcq.why}`;
      const attempt = state.reteachCount + 1;
      // The reteach gets the full question it is reteaching against (v12) —
      // stem, options, pick, correct — so it can bridge mistake ↔ question.
      const reteach = await deps.gen({
        system: system(ctx),
        turns: [{ role: "user", content: buildReteachPrompt(concept, mcq, routed.answerIndex ?? -1, attempt) }],
      });
      return {
        state: { ...state, reteachCount: attempt, lastWrongIndex: routed.answerIndex ?? null },
        replies: [review, reteach, renderMcq(mcq)],
        effects: [{ kind: "concept_failed", conceptId: concept.id }],
      };
    }

    case "question": {
      const target = concept ?? ctx.unit.concepts[ctx.unit.concepts.length - 1];
      const answer = await deps.gen({
        system: system(ctx),
        turns: [{ role: "user", content: buildAnswerPrompt(target, message, situationFor(ctx, state)) }],
      });
      const pending = pendingQuestion(ctx, state);
      return { state, replies: pending ? [answer, pending] : [answer], effects: [] };
    }

    case "confused": {
      const target = concept ?? ctx.unit.concepts[ctx.unit.concepts.length - 1];
      const attempt = state.reteachCount + 1;
      // v14: an open teaching-quiz question the student never attempted —
      // "I don't get it" points at the QUESTION, not the concept: rephrase
      // the stem (no answer-tipping) instead of re-lecturing. After a wrong
      // attempt the concept reteach ladder still applies — the review already
      // revealed the answer, so the gap is understanding, not parsing.
      // (reteachCount doubles as the clarify counter: a student who needed
      // clarifications and then still missed IS deeper in the ladder.)
      const clarifyStem = state.phase === "quizzing" && concept && state.lastWrongIndex === null;
      const prompt = clarifyStem
        ? buildClarifyQuestionPrompt(concept, currentMcq(ctx, state), attempt)
        : buildConfusedReteachPrompt(target, attempt, situationFor(ctx, state));
      const reteach = await deps.gen({
        system: system(ctx),
        turns: [{ role: "user", content: prompt }],
      });
      const phase = state.phase === "teaching" ? "quiz_offer" : state.phase;
      const pending = pendingQuestion(ctx, state);
      return {
        state: { ...state, phase, reteachCount: attempt },
        replies: pending ? [reteach, pending] : [reteach],
        effects: [],
      };
    }

    case "whats_next": {
      if (!concept) break;
      // Abandoning a REVIEW isn't a skip — the concept was already passed, so
      // no debt; just go back to where the student was.
      if (state.reviewReturnIndex !== null) {
        const back = await returnToFrontier(deps, ctx, state);
        return {
          state: back.state,
          replies: [`${REVIEW_SKIPPED}\n\n${back.replies[0]}`, ...back.replies.slice(1)],
          effects: [],
        };
      }
      const adv = await advanceAfterConcept(deps, ctx, state);
      return {
        state: adv.state,
        replies: [`אין בעיה — רשמתי לחזור על זה בהמשך.\n\n${adv.replies[0]}`, ...adv.replies.slice(1)],
        effects: [{ kind: "debt_logged", conceptId: concept.id }],
      };
    }

    case "restart_concept": {
      // Owner feature: start the CURRENT lesson over — the canonical lesson
      // again with fresh counters. No progress rows are touched. Mid-exam the
      // exam wins; at the exam offer there is no lesson to restart.
      if (state.phase === "unit_exam") {
        const mcq = ctx.exam?.[state.mcqIndex];
        return {
          state,
          replies: [mcq ? `${EXAM_MIDWAY}\n\n${renderMcq(mcq)}` : EXAM_MIDWAY],
          effects: [],
        };
      }
      if (!concept) {
        return { state, replies: [EXAM_OFFER], effects: [] };
      }
      const taught = await teachAndCheck(deps, ctx, {
        ...state,
        mcqIndex: 0,
        reteachCount: 0,
        missionAttempts: 0,
        lastWrongIndex: null,
      });
      return { state: taught.state, replies: taught.replies, effects: [] };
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
    turns: [{ role: "user", content: buildAnswerPrompt(target, message, situationFor(ctx, state)) }],
  });
  const pending = pendingQuestion(ctx, state);
  return { state, replies: pending ? [answer, pending] : [answer], effects: [] };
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
  if (state.phase === "recap") {
    if (state.warmupQueue.length > 0) {
      return warmupTurn(deps, { ...ctx, exam }, state, message);
    }
    // Defensive: recap with nothing queued should never persist, but if it
    // does, behave like a normal quiz_offer turn.
    return studentTurn(deps, { ...ctx, exam }, { ...state, phase: "quiz_offer" }, message);
  }
  if (state.phase === "mission") {
    return missionTurn(deps, { ...ctx, exam }, state, message);
  }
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
    if (routed.intent === "quiz_consent") {
      // Deliberately NOT studentTurn-with-exam: a consent word there would
      // restart the exam and wipe examAnswers (2A review finding).
      return {
        state,
        replies: [`${EXAM_MIDWAY}\n\n${renderMcq(exam[Math.min(state.mcqIndex, exam.length - 1)])}`],
        effects: [],
      };
    }
    // Other non-answers during an exam: answer briefly, don't advance the exam.
    // The exam rides along so the tutor can see (and re-show) the open exam
    // question — safe here because quiz_consent was already intercepted above,
    // so nothing can restart the exam or wipe examAnswers (2A review finding).
    return studentTurn(deps, { ...ctx, exam }, state, message);
  }
  return studentTurn(deps, { ...ctx, exam }, state, message);
}
