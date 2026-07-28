import type { Course, Unit } from "./content/schema";

export type Effect =
  | { kind: "concept_passed"; conceptId: string }
  | { kind: "concept_failed"; conceptId: string }
  | { kind: "debt_logged"; conceptId: string }
  | { kind: "debt_cleared"; conceptId: string }
  | { kind: "mission_passed"; conceptId: string }
  | { kind: "mission_failed"; conceptId: string }
  | { kind: "mission_skipped"; conceptId: string }
  | { kind: "exam_result"; unitId: string; score: number; passed: boolean; review: string };

type ConceptWhere = { userId_courseSlug_conceptId: { userId: string; courseSlug: string; conceptId: string } };

export type ProgressDb = {
  conceptProgress: {
    upsert: (args: {
      where: ConceptWhere;
      update: { status: string; lastReviewedAt: Date; attempts: { increment: number } };
      create: { userId: string; courseSlug: string; conceptId: string; status: string; attempts: number; lastReviewedAt: Date };
    }) => Promise<unknown>;
  };
  debtItem: {
    upsert: (args: {
      where: ConceptWhere;
      update: { clearedAt: null };
      create: { userId: string; courseSlug: string; conceptId: string };
    }) => Promise<unknown>;
    updateMany: (args: {
      where: { userId: string; courseSlug: string; conceptId: string; clearedAt: null };
      data: { clearedAt: Date };
    }) => Promise<unknown>;
  };
  missionProgress: {
    upsert: (args: {
      where: ConceptWhere;
      // attempts counts VERIFICATION attempts — a skip updates status only.
      update: { status: string; lastAttemptAt: Date; attempts: { increment: number } };
      create: { userId: string; courseSlug: string; conceptId: string; status: string; attempts: number; lastAttemptAt: Date };
    }) => Promise<unknown>;
  };
  unitExamResult: {
    create: (args: {
      data: { userId: string; courseSlug: string; unitId: string; score: number; passed: boolean; review: string };
    }) => Promise<unknown>;
  };
};

export async function applyEffects(
  db: ProgressDb,
  userId: string,
  courseSlug: string,
  effects: Effect[],
  now: Date,
): Promise<void> {
  for (const e of effects) {
    if (e.kind === "concept_passed" || e.kind === "concept_failed") {
      const status = e.kind === "concept_passed" ? "passed" : "failed";
      await db.conceptProgress.upsert({
        where: { userId_courseSlug_conceptId: { userId, courseSlug, conceptId: e.conceptId } },
        update: { status, lastReviewedAt: now, attempts: { increment: 1 } },
        create: { userId, courseSlug, conceptId: e.conceptId, status, attempts: 1, lastReviewedAt: now },
      });
    } else if (e.kind === "debt_logged") {
      await db.debtItem.upsert({
        where: { userId_courseSlug_conceptId: { userId, courseSlug, conceptId: e.conceptId } },
        update: { clearedAt: null },
        create: { userId, courseSlug, conceptId: e.conceptId },
      });
    } else if (e.kind === "debt_cleared") {
      await db.debtItem.updateMany({
        where: { userId, courseSlug, conceptId: e.conceptId, clearedAt: null },
        data: { clearedAt: now },
      });
    } else if (e.kind === "mission_passed" || e.kind === "mission_failed" || e.kind === "mission_skipped") {
      const status = e.kind === "mission_passed" ? "passed" : e.kind === "mission_failed" ? "failed" : "skipped";
      const attempt = e.kind === "mission_skipped" ? 0 : 1;
      await db.missionProgress.upsert({
        where: { userId_courseSlug_conceptId: { userId, courseSlug, conceptId: e.conceptId } },
        update: { status, lastAttemptAt: now, attempts: { increment: attempt } },
        create: { userId, courseSlug, conceptId: e.conceptId, status, attempts: attempt, lastAttemptAt: now },
      });
    } else {
      await db.unitExamResult.create({
        data: { userId, courseSlug, unitId: e.unitId, score: e.score, passed: e.passed, review: e.review },
      });
    }
  }
}

export type ProgressReadDb = {
  conceptProgress: {
    findMany: (args: {
      where: { userId: string; courseSlug: string; status: string };
      select: { conceptId: true; lastReviewedAt: true };
    }) => Promise<Array<{ conceptId: string; lastReviewedAt: Date }>>;
  };
  debtItem: {
    findMany: (args: {
      where: { userId: string; courseSlug: string; clearedAt: null };
      select: { conceptId: true };
    }) => Promise<Array<{ conceptId: string }>>;
  };
  unitExamResult: {
    findMany: (args: {
      where: { userId: string; courseSlug: string; unitId: string; passed: true };
    }) => Promise<Array<{ passed: boolean }>>;
  };
};

export async function getUnitProgress(
  db: ProgressReadDb,
  userId: string,
  courseSlug: string,
  unit: Unit,
): Promise<{
  passedConceptIds: string[];
  openDebtIds: string[];
  examPassed: boolean;
  passedRows: Array<{ conceptId: string; lastReviewedAt: Date }>;
}> {
  const unitConceptIds = new Set(unit.concepts.map((c) => c.id));
  const passed = await db.conceptProgress.findMany({
    where: { userId, courseSlug, status: "passed" },
    select: { conceptId: true, lastReviewedAt: true },
  });
  const debt = await db.debtItem.findMany({
    where: { userId, courseSlug, clearedAt: null },
    select: { conceptId: true },
  });
  const exams = await db.unitExamResult.findMany({
    where: { userId, courseSlug, unitId: unit.id, passed: true },
  });
  const passedRows = passed
    .filter((r) => unitConceptIds.has(r.conceptId))
    .map((r) => ({ conceptId: r.conceptId, lastReviewedAt: r.lastReviewedAt }));
  return {
    passedConceptIds: passedRows.map((r) => r.conceptId),
    openDebtIds: debt.map((r) => r.conceptId).filter((id) => unitConceptIds.has(id)),
    examPassed: exams.length > 0,
    passedRows,
  };
}

export type ExamReadDb = Pick<ProgressReadDb, "unitExamResult">;

/** Server-authoritative unit gate: the current unit is the first one without
 * a passing exam result. Unit N+1 is unreachable until unit N is passed. */
export async function resolveCurrentUnit(
  db: ExamReadDb,
  userId: string,
  course: Course,
): Promise<{ kind: "unit"; unit: Unit; index: number } | { kind: "course_done" }> {
  for (const [index, unit] of course.units.entries()) {
    const passed = await db.unitExamResult.findMany({
      where: { userId, courseSlug: course.slug, unitId: unit.id, passed: true },
    });
    if (passed.length === 0) return { kind: "unit", unit, index };
  }
  return { kind: "course_done" };
}

export function stalestPassed(
  rows: Array<{ conceptId: string; lastReviewedAt: Date }>,
  count: number,
): string[] {
  return [...rows]
    .sort((a, b) => a.lastReviewedAt.getTime() - b.lastReviewedAt.getTime())
    .slice(0, count)
    .map((r) => r.conceptId);
}
