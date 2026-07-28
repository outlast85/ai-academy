import { describe, it, expect } from "vitest";
import { courseSchema } from "@/lib/content/schema";

const validCourse = {
  slug: "test-course",
  title: { he: "קורס בדיקה", en: "Test Course" },
  shelf: "applied",
  status: "live",
  description: "תיאור הקורס",
  estimatedHours: 10,
  units: [
    {
      id: "u1",
      title: "יחידה 1",
      goal: "אחרי היחידה הזו תדעו X",
      estimatedMinutes: 45,
      examPassThreshold: 0.8,
      concepts: [
        {
          id: "c1",
          title: "מושג ראשון",
          teachingNotes: "העובדות שמותר למורה ללמד.",
          mcqs: [
            { stem: "מה נכון?", options: ["א", "ב", "ג"], correctIndex: 1, why: "כי ככה." },
          ],
        },
      ],
    },
  ],
};

describe("courseSchema", () => {
  it("accepts a valid course", () => {
    expect(courseSchema.parse(validCourse).slug).toBe("test-course");
  });

  it("rejects a bad shelf", () => {
    expect(() => courseSchema.parse({ ...validCourse, shelf: "video" })).toThrow();
  });

  it("rejects an MCQ whose correctIndex is out of range", () => {
    const bad = structuredClone(validCourse);
    bad.units[0].concepts[0].mcqs[0].correctIndex = 9;
    expect(() => courseSchema.parse(bad)).toThrow();
  });

  it("rejects a concept with no MCQs", () => {
    const bad = structuredClone(validCourse);
    bad.units[0].concepts[0].mcqs = [];
    expect(() => courseSchema.parse(bad)).toThrow();
  });

  it("allows a coming_soon course with no units", () => {
    const soon = { ...validCourse, slug: "soon", status: "coming_soon", units: [] };
    expect(courseSchema.parse(soon).units).toEqual([]);
  });

  it("rejects a live course with no units", () => {
    const live = { ...validCourse, units: [] };
    expect(() => courseSchema.parse(live)).toThrow(/live course must have at least one unit/);
  });

  it("defaults examPassThreshold to 0.8", () => {
    const c = structuredClone(validCourse);
    delete (c.units[0] as Record<string, unknown>).examPassThreshold;
    expect(courseSchema.parse(c).units[0].examPassThreshold).toBe(0.8);
  });

  it("accepts a concept with a full mission and keeps mission optional", () => {
    const c = structuredClone(validCourse);
    (c.units[0].concepts[0] as Record<string, unknown>).mission = {
      tool: "כלי",
      task: "משימה",
      evidencePrompt: "הדבק ראיות",
      verificationNotes: "עובר אם יש ראיות",
    };
    const parsed = courseSchema.parse(c);
    expect(parsed.units[0].concepts[0].mission?.tool).toBe("כלי");
    expect(parsed.units[0].concepts[1]?.mission).toBeUndefined();
  });

  it("rejects a mission missing verificationNotes (the verifier's fence)", () => {
    const c = structuredClone(validCourse);
    (c.units[0].concepts[0] as Record<string, unknown>).mission = {
      tool: "כלי",
      task: "משימה",
      evidencePrompt: "הדבק",
    };
    expect(() => courseSchema.parse(c)).toThrow();
  });
});
