import { describe, it, expect, vi } from "vitest";
import { applyEffects, getUnitProgress, resolveCurrentUnit, stalestPassed } from "@/lib/progress";
import type { Course, Unit } from "@/lib/content/schema";

const NOW = new Date("2026-07-21T00:00:00Z");

function fakeDb() {
  return {
    conceptProgress: {
      upsert: vi.fn().mockResolvedValue({}),
      findMany: vi.fn().mockResolvedValue([
        { conceptId: "c1", status: "passed", lastReviewedAt: NOW },
      ]),
    },
    debtItem: {
      upsert: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({}),
      findMany: vi.fn().mockResolvedValue([{ conceptId: "c2" }]),
    },
    missionProgress: {
      upsert: vi.fn().mockResolvedValue({}),
    },
    unitExamResult: {
      create: vi.fn().mockResolvedValue({}),
      findMany: vi.fn().mockResolvedValue([{ passed: true }]),
    },
  };
}

describe("applyEffects", () => {
  it("writes concept_passed as an upsert bumping attempts and status", async () => {
    const db = fakeDb();
    await applyEffects(db, "u1", "course", [{ kind: "concept_passed", conceptId: "c1" }], NOW);
    expect(db.conceptProgress.upsert).toHaveBeenCalledWith({
      where: { userId_courseSlug_conceptId: { userId: "u1", courseSlug: "course", conceptId: "c1" } },
      update: { status: "passed", lastReviewedAt: NOW, attempts: { increment: 1 } },
      create: { userId: "u1", courseSlug: "course", conceptId: "c1", status: "passed", attempts: 1, lastReviewedAt: NOW },
    });
  });

  it("logs debt via upsert that reopens cleared debt", async () => {
    const db = fakeDb();
    await applyEffects(db, "u1", "course", [{ kind: "debt_logged", conceptId: "c3" }], NOW);
    expect(db.debtItem.upsert).toHaveBeenCalledWith({
      where: { userId_courseSlug_conceptId: { userId: "u1", courseSlug: "course", conceptId: "c3" } },
      update: { clearedAt: null },
      create: { userId: "u1", courseSlug: "course", conceptId: "c3" },
    });
  });

  it("clears debt by setting clearedAt", async () => {
    const db = fakeDb();
    await applyEffects(db, "u1", "course", [{ kind: "debt_cleared", conceptId: "c2" }], NOW);
    expect(db.debtItem.updateMany).toHaveBeenCalledWith({
      where: { userId: "u1", courseSlug: "course", conceptId: "c2", clearedAt: null },
      data: { clearedAt: NOW },
    });
  });

  it("writes exam results", async () => {
    const db = fakeDb();
    await applyEffects(db, "u1", "course", [{ kind: "exam_result", unitId: "u", score: 0.9, passed: true, review: "טוב" }], NOW);
    expect(db.unitExamResult.create).toHaveBeenCalled();
  });

  it("mission_passed upserts status=passed and counts the verification attempt", async () => {
    const db = fakeDb();
    await applyEffects(db, "u1", "course", [{ kind: "mission_passed", conceptId: "c1" }], NOW);
    expect(db.missionProgress.upsert).toHaveBeenCalledWith({
      where: { userId_courseSlug_conceptId: { userId: "u1", courseSlug: "course", conceptId: "c1" } },
      update: { status: "passed", lastAttemptAt: NOW, attempts: { increment: 1 } },
      create: { userId: "u1", courseSlug: "course", conceptId: "c1", status: "passed", attempts: 1, lastAttemptAt: NOW },
    });
  });

  it("mission_failed counts the attempt with status=failed", async () => {
    const db = fakeDb();
    await applyEffects(db, "u1", "course", [{ kind: "mission_failed", conceptId: "c1" }], NOW);
    const args = db.missionProgress.upsert.mock.calls[0][0];
    expect(args.update).toEqual({ status: "failed", lastAttemptAt: NOW, attempts: { increment: 1 } });
  });

  it("mission_skipped records the skip WITHOUT counting an attempt", async () => {
    const db = fakeDb();
    await applyEffects(db, "u1", "course", [{ kind: "mission_skipped", conceptId: "c1" }], NOW);
    const args = db.missionProgress.upsert.mock.calls[0][0];
    expect(args.update).toEqual({ status: "skipped", lastAttemptAt: NOW, attempts: { increment: 0 } });
    expect(args.create.attempts).toBe(0);
  });
});

describe("getUnitProgress", () => {
  it("aggregates passed concepts, open debt, exam state", async () => {
    const db = fakeDb();
    const unit = { id: "u", concepts: [{ id: "c1" }, { id: "c2" }] } as unknown as Unit;
    const p = await getUnitProgress(db, "u1", "course", unit);
    expect(p).toEqual({
      passedConceptIds: ["c1"],
      openDebtIds: ["c2"],
      examPassed: true,
      passedRows: [{ conceptId: "c1", lastReviewedAt: NOW }], // the rows recap needs
    });
  });
});

describe("resolveCurrentUnit", () => {
  const course = {
    slug: "course",
    units: [{ id: "u1" }, { id: "u2" }],
  } as unknown as Course;
  function examDb(passedUnits: string[]) {
    return {
      unitExamResult: {
        findMany: async (args: { where: { unitId: string } }) =>
          passedUnits.includes(args.where.unitId) ? [{ passed: true }] : [],
      },
    };
  }
  it("returns the first unit with no passing exam", async () => {
    const r = await resolveCurrentUnit(examDb([]), "u", course);
    expect(r).toEqual({ kind: "unit", unit: course.units[0], index: 0 });
  });
  it("skips passed units", async () => {
    const r = await resolveCurrentUnit(examDb(["u1"]), "u", course);
    expect(r).toEqual({ kind: "unit", unit: course.units[1], index: 1 });
  });
  it("course_done when every unit is passed", async () => {
    expect(await resolveCurrentUnit(examDb(["u1", "u2"]), "u", course)).toEqual({ kind: "course_done" });
  });
});

describe("stalestPassed", () => {
  it("returns oldest-first up to count", () => {
    const rows = [
      { conceptId: "new", lastReviewedAt: new Date("2026-07-20") },
      { conceptId: "old", lastReviewedAt: new Date("2026-07-01") },
      { conceptId: "mid", lastReviewedAt: new Date("2026-07-10") },
    ];
    expect(stalestPassed(rows, 2)).toEqual(["old", "mid"]);
  });
});
