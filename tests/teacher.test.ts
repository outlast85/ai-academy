import { describe, it, expect } from "vitest";
import {
  buildTutorSystem,
  buildTeachPrompt,
  buildReteachPrompt,
  buildAnswerPrompt,
  QUIZ_OFFER,
  TEACHER_VERSION,
} from "@/lib/engine/teacher";

const concept = { title: "לולאת הסוכן", teachingNotes: "עובדה אחת. עובדה שתיים." };

describe("teacher config", () => {
  it("system prompt carries the core rules in Hebrew", () => {
    const sys = buildTutorSystem({ courseTitle: "קורס", certPrep: false });
    expect(sys).toContain("מושג אחד");           // one concept per message
    expect(sys).toContain("אל תלמד עובדות");      // notes-only fence
    expect(sys).toContain("בעברית");
    expect(sys).not.toContain("ניסוח בסגנון מבחן"); // exam phrasing only for cert prep
  });

  it("cert-prep mode announces exam phrasing", () => {
    const sys = buildTutorSystem({ courseTitle: "קורס", certPrep: true });
    expect(sys).toContain("ניסוח בסגנון מבחן");
  });

  it("forbids analogies and personal questions (v2 owner rule)", () => {
    const sys = buildTutorSystem({ courseTitle: "קורס", certPrep: false });
    expect(sys).toContain("בלי אנלוגיות");
    expect(sys).toContain("שאלות אישיות");
    expect(sys).not.toContain("אנלוגיה אחת");
  });

  it("teach prompt injects the notes verbatim and only the notes", () => {
    const p = buildTeachPrompt(concept);
    expect(p).toContain("עובדה אחת. עובדה שתיים.");
    expect(p).toContain("לולאת הסוכן");
  });

  it("reteach prompt references the wrong answer and demands a different explanation", () => {
    const p = buildReteachPrompt(concept, "מודל גדול יותר");
    expect(p).toContain("מודל גדול יותר");
    expect(p).toContain("אחרת");                  // explain DIFFERENTLY
  });

  it("answer prompt scopes to notes", () => {
    const p = buildAnswerPrompt(concept, "מה זה כלי?");
    expect(p).toContain("מה זה כלי?");
    expect(p).toContain(concept.teachingNotes);
  });

  it("exports the exact quiz-offer string and a version", () => {
    expect(QUIZ_OFFER).toBe("שאלות, או שנעבור לבדיקה?");
    expect(TEACHER_VERSION).toBeGreaterThanOrEqual(2);
  });
});
