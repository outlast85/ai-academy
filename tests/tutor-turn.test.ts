import { describe, it, expect, vi } from "vitest";
import { runTutorTurn, turnBodySchema } from "@/lib/tutor-turn";
import { COURSE_FINAL_UNIT_ID } from "@/lib/engine/examiner";
import { FINAL_OFFER } from "@/lib/engine/tutor";
import { initialState, type SessionState } from "@/lib/engine/state";
import type { Course } from "@/lib/content/schema";

// v15: a lesson is followed by the continue-hint — there is no per-concept check.
const CONTINUE_HINT = 'כשתהיה מוכן להמשיך — כתוב "נמשיך" 🙂';

const course = {
  slug: "course",
  title: { he: "קורס", en: "Course" },
  shelf: "applied",
  status: "live",
  description: "ד",
  estimatedHours: 1,
  units: [
    {
      id: "u1",
      title: "יחידה",
      goal: "מטרה",
      estimatedMinutes: 30,
      examPassThreshold: 0.8,
      concepts: [
        {
          id: "c1",
          title: "מושג",
          teachingNotes: "עובדות.",
          mcqs: [{ stem: "שאלה?", options: ["רע", "נכון", "רע2"], correctIndex: 1, why: "כי" }],
        },
      ],
    },
  ],
} as unknown as Course;

const user = { id: "user1" };
const now = new Date("2026-07-21T10:00:00.000Z");

type FakeDbOpts = {
  msgCount?: number; // cap counter
  sessionAgeHours?: number; // how old lastActiveAt is
  hasHistory?: boolean;
  state?: SessionState;
  examPassed?: boolean;
  // v15: the course final's result row lives under the "__course__" sentinel —
  // its presence is what marks the course truly done.
  finalTaken?: boolean;
};

function fakeDb(opts: FakeDbOpts = {}) {
  const lastActiveAt = new Date(now.getTime() - (opts.sessionAgeHours ?? 0) * 3600_000);
  return {
    chatSession: {
      upsert: vi.fn().mockResolvedValue({
        id: "s1",
        state: opts.state ?? null,
        lastActiveAt,
        createdAt: new Date("2026-07-01T00:00:00.000Z"),
      }),
    },
    chatMessage: {
      count: vi.fn().mockResolvedValue(opts.msgCount ?? 0),
      findFirst: vi.fn().mockResolvedValue(opts.hasHistory ? { id: "m1" } : null),
      findMany: vi.fn().mockResolvedValue([]),
    },
    conceptProgress: { findMany: vi.fn().mockResolvedValue([]) },
    debtItem: { findMany: vi.fn().mockResolvedValue([]) },
    unitExamResult: {
      findMany: vi.fn(async ({ where }: { where: { unitId: string } }) => {
        const taken = where.unitId === COURSE_FINAL_UNIT_ID ? opts.finalTaken : opts.examPassed;
        return taken ? [{ passed: true }] : [];
      }),
    },
  };
}

function deps(genText = "טקסט") {
  return { gen: vi.fn().mockResolvedValue(genText), classify: vi.fn().mockResolvedValue("question") };
}

describe("turnBodySchema", () => {
  it("accepts start-only and message bodies, rejects empty", () => {
    expect(turnBodySchema.safeParse({ slug: "c", start: true }).success).toBe(true);
    expect(turnBodySchema.safeParse({ slug: "c", message: "היי" }).success).toBe(true);
    expect(turnBodySchema.safeParse({ slug: "c", goto: "concept-id" }).success).toBe(true);
    expect(turnBodySchema.safeParse({ slug: "c" }).success).toBe(false);
    expect(turnBodySchema.safeParse({ slug: "c", message: "" }).success).toBe(false);
  });
});

describe("runTutorTurn", () => {
  it("every unit passed AND the final taken → course_done, nothing else touched", async () => {
    const db = fakeDb({ examPassed: true, finalTaken: true });
    const d = deps();
    const r = await runTutorTurn({ deps: d, db, user, course, body: { slug: "course", message: "היי" }, now, cap: 200 });
    expect(r).toEqual({ kind: "course_done" });
    expect(d.gen).not.toHaveBeenCalled();
    expect(db.chatSession.upsert).not.toHaveBeenCalled();
  });

  it("capped user → capped outcome with the exact copy, zero model calls", async () => {
    const db = fakeDb({ msgCount: 200 });
    const d = deps();
    const r = await runTutorTurn({ deps: d, db, user, course, body: { slug: "course", message: "היי" }, now, cap: 200 });
    expect(r).toEqual({ kind: "capped", message: "הגעת למגבלה היומית — נתראה מחר!" });
    expect(d.gen).not.toHaveBeenCalled();
    expect(d.classify).not.toHaveBeenCalled();
  });

  it("start on an empty session → startTurn teaches concept 0; system knows nothing personal", async () => {
    const db = fakeDb({ hasHistory: false });
    const d = deps("שיעור ראשון");
    const r = await runTutorTurn({ deps: d, db, user, course, body: { slug: "course", start: true }, now, cap: 200 });
    expect(r.kind).toBe("turn");
    if (r.kind !== "turn") return;
    expect(r.userMessage).toBeNull();
    expect(r.result.replies[0]).toContain("שיעור ראשון");
    expect(r.result.replies[1]).toBe(CONTINUE_HINT); // v15: the student paces, no check
    expect(r.result.state.phase).toBe("quiz_offer");
    expect(d.gen.mock.calls[0][0].system).toContain("מושג אחד");
  });

  it("start with history but no gap → noop", async () => {
    const db = fakeDb({ hasHistory: true, sessionAgeHours: 2 });
    const d = deps();
    const r = await runTutorTurn({ deps: d, db, user, course, body: { slug: "course", start: true }, now, cap: 200 });
    expect(r).toEqual({ kind: "noop" });
    expect(d.gen).not.toHaveBeenCalled();
  });

  it("start with history after >24h → recap turn (no-progress fast path: zero gen calls)", async () => {
    const db = fakeDb({ hasHistory: true, sessionAgeHours: 30 });
    const d = deps("תקציר חם");
    const r = await runTutorTurn({ deps: d, db, user, course, body: { slug: "course", start: true }, now, cap: 200 });
    expect(r.kind).toBe("turn");
    if (r.kind !== "turn") return;
    expect(r.result.replies[0]).toBe("ברוכים השבים! ממשיכים מאיפה שעצרנו.");
    // (no passed concepts/debt in this fake → buildRecap's no-progress fast path, no warm-ups)
    expect(r.result.state.phase).toBe("teaching"); // unchanged initialState phase
  });

  it("a message → handleTurn runs with the injected exam (state says unit_exam → examTurn path)", async () => {
    const examState: SessionState = { ...initialState(), conceptIndex: 1, phase: "unit_exam", mcqIndex: 0, examAnswers: [] };
    const db = fakeDb({ hasHistory: true, state: examState });
    const d = deps("סקירת בוחן");
    const r = await runTutorTurn({ deps: d, db, user, course, body: { slug: "course", message: "2" }, now, cap: 200 });
    expect(r.kind).toBe("turn");
    if (r.kind !== "turn") return;
    // one-concept unit: answering q1 correctly finishes the exam
    expect(r.result.replies[0]).toContain("תוצאת המבחן: 1 מתוך 1");
    expect(r.result.effects.some((e) => e.kind === "exam_result")).toBe(true);
    expect(r.userMessage).toBe("2");
  });

  it("garbage persisted state falls back to initialState instead of crashing", async () => {
    const db = fakeDb({ hasHistory: true, state: { totally: "broken" } as unknown as SessionState });
    const d = deps("שיעור");
    const r = await runTutorTurn({ deps: d, db, user, course, body: { slug: "course", message: "היי" }, now, cap: 200 });
    expect(r.kind).toBe("turn");
  });
});

describe("runTutorTurn — the course final (v15)", () => {
  it("all units passed but no final row → start offers the final deterministically", async () => {
    const db = fakeDb({ examPassed: true, hasHistory: true });
    const d = deps();
    const r = await runTutorTurn({ deps: d, db, user, course, body: { slug: "course", start: true }, now, cap: 200 });
    expect(r.kind).toBe("turn");
    if (r.kind !== "turn") return;
    expect(r.result.replies).toEqual([FINAL_OFFER]);
    expect(r.userMessage).toBeNull();
    expect(r.result.effects).toEqual([]);
    expect(d.gen).not.toHaveBeenCalled();
    expect(d.classify).not.toHaveBeenCalled();
  });

  it("consent in final mode starts the cross-course exam with its first question", async () => {
    const db = fakeDb({ examPassed: true, hasHistory: true });
    const d = deps();
    const r = await runTutorTurn({ deps: d, db, user, course, body: { slug: "course", message: "כן" }, now, cap: 200 });
    expect(r.kind).toBe("turn");
    if (r.kind !== "turn") return;
    expect(r.result.state.phase).toBe("course_exam");
    expect(r.result.state.examAnswers).toEqual([]);
    expect(r.result.replies[0]).toContain("המבחן המסכם של הקורס");
    expect(r.result.replies[0]).toContain("שאלה?");
    expect(d.gen).not.toHaveBeenCalled(); // deterministic
  });

  it("anything else in final mode is answered and the final is re-offered", async () => {
    const db = fakeDb({ examPassed: true, hasHistory: true });
    const d = deps("תשובה קצרה");
    const r = await runTutorTurn({ deps: d, db, user, course, body: { slug: "course", message: "רגע, מה זה מבחן מסכם?" }, now, cap: 200 });
    expect(r.kind).toBe("turn");
    if (r.kind !== "turn") return;
    expect(r.result.replies[0]).toBe("תשובה קצרה");
    expect(r.result.replies.at(-1)).toBe(FINAL_OFFER);
    expect(r.result.state.phase).not.toBe("course_exam");
  });
});

describe("runTutorTurn — goto navigation gate (server-authoritative)", () => {
  // Two concepts so a frontier can sit past a reviewable target.
  const twoConceptCourse = {
    ...course,
    units: [
      {
        ...(course.units[0] as object),
        concepts: [
          (course.units[0] as { concepts: unknown[] }).concepts[0],
          {
            id: "c2",
            title: "מושג שני",
            teachingNotes: "עובדות שניות.",
            mcqs: [{ stem: "שאלה שנייה?", options: ["נכון", "רע"], correctIndex: 0, why: "כי" }],
          },
        ],
      },
    ],
  } as unknown as Course;

  it("allows jumping back behind the frontier and records the visible user action", async () => {
    const state: SessionState = { ...initialState(), phase: "quizzing", conceptIndex: 1 };
    const db = fakeDb({ hasHistory: true, state });
    const d = deps("שיעור רענון");
    const r = await runTutorTurn({ deps: d, db, user, course: twoConceptCourse, body: { slug: "course", goto: "c1" }, now, cap: 200 });
    expect(r.kind).toBe("turn");
    if (r.kind !== "turn") return;
    expect(r.userMessage).toContain("⏪ חזרה לשיעור");
    expect(r.result.state.conceptIndex).toBe(0);
    expect(r.result.state.reviewReturnIndex).toBe(1);
  });

  it("rejects the frontier itself, unknown ids, and mid-exam jumps as noops", async () => {
    const atFrontier: SessionState = { ...initialState(), phase: "quizzing", conceptIndex: 1 };
    const dbA = fakeDb({ hasHistory: true, state: atFrontier });
    expect(
      (await runTutorTurn({ deps: deps(), db: dbA, user, course: twoConceptCourse, body: { slug: "course", goto: "c2" }, now, cap: 200 })).kind,
    ).toBe("noop");
    const dbB = fakeDb({ hasHistory: true, state: atFrontier });
    expect(
      (await runTutorTurn({ deps: deps(), db: dbB, user, course: twoConceptCourse, body: { slug: "course", goto: "nope" }, now, cap: 200 })).kind,
    ).toBe("noop");
    const midExam: SessionState = { ...initialState(), phase: "unit_exam", conceptIndex: 2, mcqIndex: 0, examAnswers: [] };
    const dbC = fakeDb({ hasHistory: true, state: midExam });
    expect(
      (await runTutorTurn({ deps: deps(), db: dbC, user, course: twoConceptCourse, body: { slug: "course", goto: "c1" }, now, cap: 200 })).kind,
    ).toBe("noop");
  });
});
