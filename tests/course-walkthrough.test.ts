import { describe, it, expect, vi } from "vitest";
import { loadCourses } from "@/lib/content/load";
import { FINAL_OFFER, handleTurn, startTurn, type TutorCtx, type TutorDeps } from "@/lib/engine/tutor";
import { buildCourseExam, buildExam, COURSE_FINAL_UNIT_ID } from "@/lib/engine/examiner";
import { initialState, type SessionState } from "@/lib/engine/state";
import type { Effect } from "@/lib/progress";
import type { Mcq, Unit } from "@/lib/content/schema";

// Drives every LIVE course's real content through the real engine, unit by unit:
// teach → «נמשיך» (or mission evidence) → ... → unit-test offer → «מוכן» →
// every question answered from the bank's correctIndex → unit done → next unit,
// and after the last unit the course FINAL. Models are fakes; what this proves
// is that no piece of real content can wedge the FSM — every concept is
// reachable, every mission gates, every exam builds, completes and passes.

const deps: TutorDeps = {
  gen: vi.fn().mockResolvedValue("שיעור מהמודל."),
  classify: vi.fn().mockResolvedValue("question"),
  verifierGen: vi.fn().mockResolvedValue("PASS"),
};

const EVIDENCE = "```\nOUTPUT OK\n```";
const CONTINUE = "נמשיך"; // v15: the student paces the lessons
const CONSENT = "מוכן"; // ...and consents to the unit test / the final

async function walkUnit(ctx: TutorCtx, exam: Mcq[]): Promise<Effect[]> {
  let state = initialState();
  const effects: Effect[] = [];
  const start = await startTurn(deps, ctx, state);
  state = start.state;
  let guard = 0;
  while (state.phase !== "unit_done") {
    if (++guard > 600) {
      throw new Error(
        `FSM guard tripped: ${ctx.courseSlug}/${ctx.unit.id} stuck at phase=${state.phase} concept=${state.conceptIndex}`,
      );
    }
    let msg: string;
    if (state.phase === "quiz_offer" || state.phase === "teaching") {
      // Mid-unit that means "next lesson"; at the exam-offer position it means
      // "start the unit test" — the offer is still consent-gated.
      msg = state.conceptIndex >= ctx.unit.concepts.length ? CONSENT : CONTINUE;
    } else if (state.phase === "mission") {
      msg = EVIDENCE;
    } else if (state.phase === "unit_exam") {
      const q = exam[state.examAnswers.length];
      msg = String(q.correctIndex + 1);
    } else {
      throw new Error(`unexpected phase ${state.phase} in ${ctx.courseSlug}/${ctx.unit.id}`);
    }
    const r = await handleTurn(deps, ctx, exam, state, msg);
    state = r.state;
    effects.push(...r.effects);
  }
  return effects;
}

/** The course final: offered after the last unit, consent-gated, then one
 * question per concept across the whole course — score + reteach, no gate.
 * Driven entirely through the real facade, exactly like a unit exam. */
async function walkFinal(ctx: TutorCtx, final: { exam: Mcq[]; concepts: Unit["concepts"] }): Promise<Effect[]> {
  const idle: SessionState = { ...initialState(), phase: "quiz_offer", conceptIndex: ctx.unit.concepts.length };

  const reoffered = await handleTurn(deps, ctx, [], idle, "רגע, מה עכשיו?");
  expect(reoffered.replies.at(-1), `${ctx.courseSlug}: the final is not re-offered`).toBe(FINAL_OFFER);
  expect(reoffered.state.phase).not.toBe("course_exam");

  const started = await handleTurn(deps, ctx, [], idle, CONSENT);
  expect(started.state.phase, `${ctx.courseSlug}: consent did not start the final`).toBe("course_exam");
  expect(started.replies[0]).toContain(final.exam[0].stem);

  let state = started.state;
  const effects: Effect[] = [];
  let guard = 0;
  while (state.phase === "course_exam") {
    if (++guard > 200) {
      throw new Error(`final guard tripped: ${ctx.courseSlug} stuck at q${state.mcqIndex} of ${final.exam.length}`);
    }
    expect(state.mcqIndex, `${ctx.courseSlug}: the final lost its place`).toBe(state.examAnswers.length);
    const q = final.exam[state.examAnswers.length];
    const r = await handleTurn(deps, ctx, [], state, String(q.correctIndex + 1));
    state = r.state;
    effects.push(...r.effects);
  }
  expect(state.phase, `${ctx.courseSlug}: the final never completed`).toBe("unit_done");
  expect(state.examAnswers, `${ctx.courseSlug}: the final did not consume every question`).toHaveLength(final.exam.length);
  return effects;
}

describe("full course walkthrough — real content through the real engine", () => {
  const live = loadCourses().filter((c) => c.status === "live");

  it("covers every live course", () => {
    expect(live.length).toBeGreaterThanOrEqual(5);
  });

  for (const course of live) {
    it(`${course.slug}: all units complete end-to-end, then the course final`, async () => {
      for (const unit of course.units as Unit[]) {
        const ctx: TutorCtx = {
          courseTitle: course.title.he,
          courseSlug: course.slug,
          certPrep: course.shelf === "cert",
          unit,
        };
        const exam = buildExam(unit);
        expect(exam.length).toBe(unit.concepts.length);

        const effects = await walkUnit(ctx, exam);

        const passedConcepts = effects
          .filter((e) => e.kind === "concept_passed")
          .map((e) => (e as { conceptId: string }).conceptId);
        for (const concept of unit.concepts) {
          expect(passedConcepts, `${course.slug}/${unit.id}: concept ${concept.id} never passed`).toContain(concept.id);
        }

        const examResults = effects.filter((e) => e.kind === "exam_result") as Array<{
          passed: boolean;
          score: number;
          unitId: string;
        }>;
        expect(examResults, `${course.slug}/${unit.id}: exam never completed`).toHaveLength(1);
        expect(examResults[0].passed, `${course.slug}/${unit.id}: all-correct exam did not pass`).toBe(true);
        expect(examResults[0].score).toBe(1);

        for (const concept of unit.concepts.filter((c) => c.mission)) {
          expect(
            effects.some((e) => e.kind === "mission_passed" && (e as { conceptId: string }).conceptId === concept.id),
            `${course.slug}/${unit.id}: mission on ${concept.id} never passed`,
          ).toBe(true);
        }
      }

      // Every unit is passed → the course final, once, across all concepts.
      const units = course.units as Unit[];
      const final = buildCourseExam(units);
      expect(final.exam.length).toBe(units.reduce((n, u) => n + u.concepts.length, 0));
      const lastUnit = units[units.length - 1];
      const finalCtx: TutorCtx = {
        courseTitle: course.title.he,
        courseSlug: course.slug,
        certPrep: course.shelf === "cert",
        unit: lastUnit,
        final,
      };

      const finalEffects = await walkFinal(finalCtx, final);
      const result = finalEffects.filter((e) => e.kind === "exam_result") as Array<{
        passed: boolean;
        score: number;
        unitId: string;
      }>;
      expect(result, `${course.slug}: the course final produced no result`).toHaveLength(1);
      expect(result[0].unitId).toBe(COURSE_FINAL_UNIT_ID);
      expect(result[0].passed).toBe(true); // the final never gates
      expect(result[0].score).toBe(1);
      expect(finalEffects.filter((e) => e.kind === "debt_logged")).toHaveLength(0);
    });
  }
});
