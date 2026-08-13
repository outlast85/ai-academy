import { describe, it, expect } from "vitest";
import {
  buildTutorSystem,
  buildTeachPrompt,
  buildReteachPrompt,
  buildConfusedReteachPrompt,
  buildAnswerPrompt,
  renderTeachingQuizSituation,
  renderExamQuizSituation,
  QUIZ_OFFER,
  TEACHER_VERSION,
} from "@/lib/engine/teacher";

const concept = { title: "לולאת הסוכן", teachingNotes: "עובדה אחת. עובדה שתיים." };
const mcq = {
  stem: "מה מאפיין לולאת סוכן?",
  options: ["היא רצה פעם אחת", "היא חוזרת עד תנאי עצירה", "היא לא קיימת"],
  correctIndex: 1,
};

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

  it("bans polite capitulation and improvised hand-back questions (v12, caught live)", () => {
    const sys = buildTutorSystem({ courseTitle: "קורס", certPrep: false });
    expect(sys).toContain('"אתה צודק"');      // rule 8: don't agree out of politeness
    expect(sys).toContain("אם באמת טעית");    // ...but a real mistake is fixed immediately
    expect(sys).toContain("אל תסיים בשאלה משלך"); // rule 7: the engine hands back, not the model
  });

  it("teach prompt injects the notes verbatim and only the notes", () => {
    const p = buildTeachPrompt(concept);
    expect(p).toContain("עובדה אחת. עובדה שתיים.");
    expect(p).toContain("לולאת הסוכן");
  });

  it("reteach prompt carries the FULL question context and the mistake↔question bridge (v12)", () => {
    const p = buildReteachPrompt(concept, mcq, 0);
    expect(p).toContain(mcq.stem);                    // the question it is reteaching against
    expect(p).toContain("היא רצה פעם אחת");           // what the student picked
    expect(p).toContain("היא חוזרת עד תנאי עצירה");   // the correct option, named
    expect(p).toContain("אפשרות 1");                  // picked index, 1-based
    expect(p).toContain("אפשרות 2");                  // correct index, 1-based
    expect(p).toContain("מה האפשרות שהוא בחר בעצם מתארת"); // the bridge instruction
    expect(p).toContain("אחרת");                      // still demands a DIFFERENT explanation
  });

  it("reteach method ladder: each attempt switches to a different teaching method", () => {
    const first = buildReteachPrompt(concept, mcq, 0, 1);
    const second = buildReteachPrompt(concept, mcq, 0, 2);
    const third = buildReteachPrompt(concept, mcq, 0, 3);
    expect(first).toContain("זווית אחרת");
    expect(second).toContain("צעדים קטנים");       // method 2: tiny steps + example
    expect(second).toContain("דוגמה קונקרטית");
    expect(third).toContain("מה המושג הוא ומה הוא לא"); // method 3: is/isn't contrast
    expect(third).toContain("איזה חלק בדיוק לא ברור");  // + targeted question
    expect(buildReteachPrompt(concept, mcq, 0, 5)).toBe(third); // ladder caps at method 3
  });

  it("confused reteach has no wrong-option bridge but climbs the same ladder", () => {
    const p = buildConfusedReteachPrompt(concept, 1);
    expect(p).toContain("לא הבין");
    expect(p).toContain("זווית אחרת");
    expect(p).not.toContain("מה האפשרות שהוא בחר"); // no option was picked
    const withSituation = buildConfusedReteachPrompt(concept, 2, renderTeachingQuizSituation(mcq, null));
    expect(withSituation).toContain(mcq.stem);       // anchored to the open question
    expect(withSituation).toContain("צעדים קטנים");
  });

  it("answer prompt scopes to notes and never ends with the model's own question", () => {
    const p = buildAnswerPrompt(concept, "מה זה כלי?");
    expect(p).toContain("מה זה כלי?");
    expect(p).toContain(concept.teachingNotes);
    expect(p).toContain("אל תסיים בשאלה משלך");
  });

  it("answer prompt with a situation carries the open question", () => {
    const p = buildAnswerPrompt(concept, "אבל לא שאלת על זה?", renderTeachingQuizSituation(mcq, 0));
    expect(p).toContain(mcq.stem);
    expect(p).toContain('התלמיד כבר ענה אפשרות 1'); // the last wrong pick is context
  });

  it("teaching situation discloses the correct answer; exam situation withholds it", () => {
    const teaching = renderTeachingQuizSituation(mcq, null);
    expect(teaching).toContain("התשובה הנכונה היא אפשרות 2");
    const exam = renderExamQuizSituation(mcq);
    expect(exam).toContain(mcq.stem);
    expect(exam).not.toContain("התשובה הנכונה היא"); // exams are un-tippable: no disclosing phrase
    expect(exam).toContain("בלי לרמוז");
  });

  it("exports the exact quiz-offer string and a version", () => {
    expect(QUIZ_OFFER).toBe("שאלות, או שנעבור לבדיקה?");
    expect(TEACHER_VERSION).toBeGreaterThanOrEqual(12);
  });
});
