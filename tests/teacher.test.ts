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

  it("bans analogies, knows nothing personal, sizes lessons (owner rules)", () => {
    const sys = buildTutorSystem({ courseTitle: "קורס", certPrep: false });
    expect(sys).toContain("בלי אנלוגיות");     // ban is load-bearing: deletion-only was tried, model analogized anyway
    expect(sys).toContain("בשום תשובה");       // ...and ALL-replies scoped: lesson-scoped ban let reteach analogize (caught live)
    expect(sys).not.toContain("אנלוגיה אחת");  // the old use-an-analogy instruction is gone
    expect(sys).not.toContain("התלמיד לא סיפר"); // no personalization fallback
    expect(sys).toContain("עד 120 מילים"); // sized lesson: the explicit cap is load-bearing (live-tested)
    expect(sys).toContain("תמיד באנגלית, בכל פעם"); // English terms EVERY time, never Hebrew-replaced (v9 owner rule)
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

  it("reteach method ladder: each attempt switches to a different teaching method", () => {
    const first = buildReteachPrompt(concept, "טעות", 1);
    const second = buildReteachPrompt(concept, "טעות", 2);
    const third = buildReteachPrompt(concept, "טעות", 3);
    expect(first).toContain("זווית אחרת");
    expect(second).toContain("צעדים קטנים");       // method 2: tiny steps + example
    expect(second).toContain("דוגמה קונקרטית");
    expect(third).toContain("מה המושג הוא ומה הוא לא"); // method 3: is/isn't contrast
    expect(third).toContain("איזה חלק בדיוק לא ברור");  // + targeted question
    expect(buildReteachPrompt(concept, "טעות", 5)).toBe(third); // ladder caps at method 3
  });

  it("answer prompt scopes to notes", () => {
    const p = buildAnswerPrompt(concept, "מה זה כלי?");
    expect(p).toContain("מה זה כלי?");
    expect(p).toContain(concept.teachingNotes);
  });

  it("exports the exact quiz-offer string and a version", () => {
    expect(QUIZ_OFFER).toBe("שאלות, או שנעבור לבדיקה?");
    expect(TEACHER_VERSION).toBeGreaterThanOrEqual(11);
  });
});
