import { z } from "zod";
import type { Course, Unit } from "./content/schema";
import { buildExam } from "./engine/examiner";
import { buildRecap, gapDays, needsRecap } from "./engine/recap";
import { parseState } from "./engine/state";
import {
  beginRecap,
  gotoConcept,
  handleTurn,
  startTurn,
  type TurnResult,
  type TutorCtx,
  type TutorDeps,
} from "./engine/tutor";
import { CAP_MESSAGE, isCapped, type CapDb } from "./cap";
import { getOrCreateSession, hasMessages, type SessionDb } from "./chat-session";
import { getUnitProgress, resolveCurrentUnit, type ProgressReadDb } from "./progress";

export const turnBodySchema = z
  .object({
    slug: z.string().min(1),
    start: z.boolean().optional(),
    message: z.string().min(1).max(4000).optional(),
    // Student navigation: conceptId to jump BACK to for review (owner feature
    // 2026-08-13). Validated server-side in runTutorTurn.
    goto: z.string().min(1).optional(),
  })
  .refine((b) => b.start === true || typeof b.message === "string" || typeof b.goto === "string", {
    message: "message required unless start or goto",
  });

export type TurnDb = SessionDb & CapDb & ProgressReadDb;

export type TurnOutcome =
  | { kind: "capped"; message: string }
  | { kind: "course_done" }
  | { kind: "noop" }
  | {
      kind: "turn";
      sessionId: string;
      unit: Unit;
      userMessage: string | null;
      result: TurnResult & { done?: boolean };
    };

/** The whole tutor-turn pipeline minus IO: reads only (the session upsert is
 * an idempotent get-or-create). The route persists `turn` outcomes in one
 * transaction. Order matters: course gate → cap (before ANY model call) →
 * session → start/recap/handleTurn. */
export async function runTutorTurn(opts: {
  deps: TutorDeps;
  db: TurnDb;
  user: { id: string };
  course: Course;
  body: { slug: string; start?: boolean; message?: string; goto?: string };
  now: Date;
  cap: number;
}): Promise<TurnOutcome> {
  const { deps, db, user, course, body, now, cap } = opts;

  const resolved = await resolveCurrentUnit(db, user.id, course);
  if (resolved.kind === "course_done") return { kind: "course_done" };
  const unit = resolved.unit;

  if (await isCapped(db, user.id, now, cap)) return { kind: "capped", message: CAP_MESSAGE };

  const session = await getOrCreateSession(db, user.id, course.slug, unit.id);
  const state = parseState(session.state);
  const ctx: TutorCtx = {
    courseTitle: course.title.he,
    courseSlug: course.slug,
    certPrep: course.shelf === "cert",
    unit,
  };
  const exam = buildExam(unit);

  if (body.goto) {
    // Server-authoritative navigation gate: only concepts strictly BEHIND the
    // frontier (nothing unlearned is reachable), never mid-exam or mid-warm-up.
    // Leaving a pending mission is fine — returning re-runs its gate.
    const targetIndex = unit.concepts.findIndex((c) => c.id === body.goto);
    const frontier = state.reviewReturnIndex ?? state.conceptIndex;
    if (
      targetIndex < 0 ||
      targetIndex >= frontier ||
      state.phase === "unit_exam" ||
      state.phase === "recap"
    ) {
      return { kind: "noop" };
    }
    const result = await gotoConcept(deps, ctx, state, targetIndex);
    return {
      kind: "turn",
      sessionId: session.id,
      unit,
      userMessage: `⏪ חזרה לשיעור: ${unit.concepts[targetIndex].title}`,
      result,
    };
  }

  if (body.start) {
    const history = await hasMessages(db, session.id);
    if (!history) {
      const result = await startTurn(deps, ctx, state);
      return { kind: "turn", sessionId: session.id, unit, userMessage: null, result };
    }
    if (needsRecap(session.lastActiveAt, now)) {
      const progress = await getUnitProgress(db, user.id, course.slug, unit);
      const recap = await buildRecap(
        { gen: deps.gen },
        {
          unit,
          passedRows: progress.passedRows,
          openDebtIds: progress.openDebtIds,
          gapDays: gapDays(session.lastActiveAt, now),
        },
      );
      const result = beginRecap(ctx, state, recap.reply, recap.warmupQueue);
      return { kind: "turn", sessionId: session.id, unit, userMessage: null, result };
    }
    return { kind: "noop" };
  }

  const result = await handleTurn(deps, ctx, exam, state, body.message ?? "");
  return { kind: "turn", sessionId: session.id, unit, userMessage: body.message ?? "", result };
}
