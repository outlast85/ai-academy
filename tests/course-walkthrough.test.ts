import { describe, it, expect, vi } from "vitest";
import { loadCourses } from "@/lib/content/load";
import { handleTurn, startTurn, type TutorCtx, type TutorDeps } from "@/lib/engine/tutor";
import { buildExam } from "@/lib/engine/examiner";
import { initialState } from "@/lib/engine/state";
import type { Effect } from "@/lib/progress";
import type { Mcq, Unit } from "@/lib/content/schema";

// Drives every LIVE course's real content through the real engine, unit by unit:
// teach → quiz consent → correct answer → (mission evidence) → unit exam → pass.
// Models are fakes; what this proves is that no piece of real content can wedge
// the FSM — every concept is reachable, every quiz grades, every exam builds,
// completes, and passes when answered from the bank's correctIndex.

const deps: TutorDeps = {
  gen: vi.fn().mockResolvedValue("שיעור מהמודל."),
  classify: vi.fn().mockResolvedValue("question"),
  verifierGen: vi.fn().mockResolvedValue("PASS"),
};

const EVIDENCE = "```\nOUTPUT OK\n```";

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
      msg = "כן";
    } else if (state.phase === "quizzing") {
      const concept = ctx.unit.concepts[state.conceptIndex];
      const mcq = concept.mcqs[Math.min(state.mcqIndex, concept.mcqs.length - 1)];
      msg = String(mcq.correctIndex + 1);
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

describe("full course walkthrough — real content through the real engine", () => {
  const live = loadCourses().filter((c) => c.status === "live");

  it("covers every live course", () => {
    expect(live.length).toBeGreaterThanOrEqual(5);
  });

  for (const course of live) {
    it(`${course.slug}: all units complete end-to-end`, async () => {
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

        for (const concept of unit.concepts.filter((c) => c.mission)) {
          expect(
            effects.some((e) => e.kind === "mission_passed" && (e as { conceptId: string }).conceptId === concept.id),
            `${course.slug}/${unit.id}: mission on ${concept.id} never passed`,
          ).toBe(true);
        }
      }
    });
  }
});
