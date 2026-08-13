import { describe, it, expect, vi } from "vitest";
import { handleTurn, type TutorCtx } from "@/lib/engine/tutor";
import { buildExam } from "@/lib/engine/examiner";
import { initialState, parseState, type SessionState } from "@/lib/engine/state";
import type { Unit } from "@/lib/content/schema";

const mission = {
  tool: "כלי צ'אט",
  task: "שלח את אותה בקשה פעמיים בשיחות נפרדות.",
  evidencePrompt: "הדבק בקשה + שתי תשובות בבלוק קוד.",
  verificationNotes: "עובר אם יש שתי תשובות שונות לאותה בקשה.",
};

const unit = {
  id: "u1",
  title: "יחידה",
  goal: "מטרה",
  estimatedMinutes: 30,
  examPassThreshold: 0.8,
  concepts: [
    {
      id: "c1",
      title: "מושג עם משימה",
      teachingNotes: "עובדות על ראשון.",
      mission,
      mcqs: [{ stem: "שאלה?", options: ["רע", "נכון", "רע2"], correctIndex: 1, why: "כי" }],
    },
    {
      id: "c2",
      title: "מושג רגיל",
      teachingNotes: "עובדות על שני.",
      mcqs: [{ stem: "שאלה שנייה?", options: ["נכון", "רע"], correctIndex: 0, why: "הסבר" }],
    },
  ],
} as unknown as Unit;

const ctx: TutorCtx = { courseTitle: "קורס", courseSlug: "course", certPrep: false, unit };
const exam = buildExam(unit);

function deps(genText = "טקסט מהמודל", classifyLabel = "question") {
  return {
    gen: vi.fn().mockResolvedValue(genText),
    classify: vi.fn().mockResolvedValue(classifyLabel),
  };
}

function quizzing(): SessionState {
  return { ...initialState(), phase: "quizzing" };
}

function missionState(attempts = 0): SessionState {
  return { ...initialState(), phase: "mission", missionAttempts: attempts };
}

const EVIDENCE = "```\nבקשה: כתוב משפט\nתשובה 1: א\nתשובה 2: ב\n```";

describe("mission entry", () => {
  it("a correct MCQ on a mission concept presents the mission instead of advancing", async () => {
    const d = deps();
    const r = await handleTurn(d, ctx, exam, quizzing(), "2");
    expect(r.state.phase).toBe("mission");
    expect(r.state.conceptIndex).toBe(0);
    expect(r.state.missionAttempts).toBe(0);
    expect(r.replies[0]).toContain("הציון שלך: 1 מתוך 1");
    expect(r.replies[1]).toContain("משימה");
    expect(r.replies[1]).toContain(mission.task);
    expect(r.replies[1]).toContain(mission.evidencePrompt);
    expect(r.effects).toEqual([
      { kind: "concept_passed", conceptId: "c1" },
      { kind: "debt_cleared", conceptId: "c1" },
    ]);
    // The brief is engine-rendered: no extra model call beyond nothing (grading is deterministic).
    expect(d.gen).not.toHaveBeenCalled();
  });

  it("a correct MCQ on a concept WITHOUT a mission advances as before", async () => {
    const d = deps();
    const state: SessionState = { ...quizzing(), conceptIndex: 1 };
    const r = await handleTurn(d, ctx, exam, state, "1");
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.state.conceptIndex).toBe(2);
  });
});

describe("mission evidence", () => {
  it("fenced evidence + PASS verdict advances with mission_passed", async () => {
    const d = deps();
    d.gen
      .mockResolvedValueOnce("PASS\nשתי התשובות שונות — מצוין.") // verifier
      .mockResolvedValueOnce("שיעור על המושג הבא"); // next teach
    const r = await handleTurn(d, ctx, exam, missionState(), EVIDENCE);
    expect(r.state.phase).toBe("quizzing"); // next concept's check is already posed (v13)
    expect(r.state.conceptIndex).toBe(1);
    expect(r.state.missionAttempts).toBe(0);
    expect(r.replies[0]).toContain("המשימה הושלמה");
    expect(r.replies[0]).toContain("שתי התשובות שונות");
    expect(r.effects).toEqual([{ kind: "mission_passed", conceptId: "c1" }]);
    // Verifier ran fresh-context: its own system, not the tutor's.
    expect(d.gen.mock.calls[0][0].system).toContain("בודק משימות");
    expect(d.classify).not.toHaveBeenCalled();
  });

  it("a long unfenced paste is treated as evidence too", async () => {
    const d = deps("PASS\nמאושר");
    d.gen.mockResolvedValueOnce("PASS\nמאושר").mockResolvedValueOnce("שיעור הבא");
    const longPaste = "בקשה: כתוב משפט. תשובה 1: " + "א".repeat(150) + " תשובה 2: משהו אחר לגמרי";
    const r = await handleTurn(d, ctx, exam, missionState(), longPaste);
    expect(r.effects[0].kind).toBe("mission_passed");
  });

  it("FAIL verdict stays in mission, counts the attempt, restates the format, no skip hint yet", async () => {
    const d = deps("FAIL\nחסרה התשובה השנייה.");
    const r = await handleTurn(d, ctx, exam, missionState(), EVIDENCE);
    expect(r.state.phase).toBe("mission");
    expect(r.state.missionAttempts).toBe(1);
    expect(r.replies[0]).toContain("עוד לא הושלמה");
    expect(r.replies[0]).toContain("חסרה התשובה השנייה");
    expect(r.replies[0]).toContain("```"); // format restatement — false positives self-explain
    expect(r.replies[0]).not.toContain("נמשיך");
    expect(r.effects).toEqual([{ kind: "mission_failed", conceptId: "c1" }]);
  });

  it("the verifier uses the NON-streaming verifierGen when the route provides it", async () => {
    const d = deps();
    const verifierGen = vi.fn().mockResolvedValue("PASS\nמאושר");
    d.gen.mockResolvedValueOnce("שיעור הבא");
    const r = await handleTurn({ ...d, verifierGen }, ctx, exam, missionState(), EVIDENCE);
    expect(r.effects).toEqual([{ kind: "mission_passed", conceptId: "c1" }]);
    expect(verifierGen).toHaveBeenCalledTimes(1);
    expect(verifierGen.mock.calls[0][0].system).toContain("בודק משימות");
    // The streaming gen carried only the student-facing next lesson.
    expect(d.gen).toHaveBeenCalledTimes(1);
    expect(d.gen.mock.calls[0][0].system).not.toContain("בודק משימות");
  });

  it("the 3rd failure surfaces the skip path", async () => {
    const d = deps("FAIL\nעדיין חסר.");
    const r = await handleTurn(d, ctx, exam, missionState(2), EVIDENCE);
    expect(r.state.missionAttempts).toBe(3);
    expect(r.replies[0]).toContain('לכתוב "נמשיך"');
  });

  it("an unparseable verdict fails closed (never a free pass)", async () => {
    const d = deps("אולי בסדר, קשה להגיד");
    const r = await handleTurn(d, ctx, exam, missionState(), EVIDENCE);
    expect(r.state.phase).toBe("mission");
    expect(r.effects).toEqual([{ kind: "mission_failed", conceptId: "c1" }]);
  });
});

describe("mission non-evidence turns", () => {
  it("«נמשיך» skips: mission_skipped + debt, advances to the next concept", async () => {
    const d = deps("שיעור על המושג הבא");
    const r = await handleTurn(d, ctx, exam, missionState(1), "נמשיך");
    expect(r.state.phase).toBe("quizzing"); // next concept's check is already posed (v13)
    expect(r.state.conceptIndex).toBe(1);
    expect(r.replies[0]).toContain("רשמתי לחזור על המושג הזה");
    expect(r.effects).toEqual([
      { kind: "mission_skipped", conceptId: "c1" },
      { kind: "debt_logged", conceptId: "c1" },
    ]);
    // Deterministic NEXT_WORD shortcut — no classify call.
    expect(d.classify).not.toHaveBeenCalled();
  });

  it("a question is answered from teaching notes PLUS the mission task, mission stays pending", async () => {
    const d = deps("תשובה קצרה", "question");
    const r = await handleTurn(d, ctx, exam, missionState(), "מה זה שיחה נפרדת?");
    expect(r.state.phase).toBe("mission");
    expect(r.replies[0]).toBe("תשובה קצרה");
    expect(r.replies[1]).toBe(mission.evidencePrompt);
    expect(r.effects).toEqual([]);
    const material = d.gen.mock.calls[0][0].turns[0].content;
    expect(material).toContain("עובדות על ראשון.");
    // Teacher rule 4 allows only supplied material — the mission task must be in it.
    expect(material).toContain(mission.task);
  });

  it("confusion re-renders the full mission brief", async () => {
    const d = deps("לא בשימוש", "confused");
    const r = await handleTurn(d, ctx, exam, missionState(), "לא הבנתי מה לעשות");
    expect(r.replies[0]).toContain(mission.task);
    expect(r.state.phase).toBe("mission");
    expect(d.gen).not.toHaveBeenCalled();
  });

  it("a bare consent word gets the evidence-format reminder incl. the skip path", async () => {
    const d = deps();
    const r = await handleTurn(d, ctx, exam, missionState(), "כן");
    expect(r.state.phase).toBe("mission");
    expect(r.replies[0]).toContain("```");
    expect(r.replies[0]).toContain(mission.evidencePrompt);
    // The way out is always visible — a student without the tool is never trapped.
    expect(r.replies[0]).toContain('"נמשיך"');
    expect(d.gen).not.toHaveBeenCalled();
  });
});

describe("mission edge cases", () => {
  it("passing the LAST concept's mission lands on the exam offer", async () => {
    const missionOnLast = {
      ...unit,
      concepts: [unit.concepts[0], { ...unit.concepts[1], mission }],
    } as unknown as Unit;
    const lastCtx: TutorCtx = { ...ctx, unit: missionOnLast };
    const d = deps("PASS\nמאושר");
    const state: SessionState = { ...missionState(), conceptIndex: 1 };
    const r = await handleTurn(d, lastCtx, buildExam(missionOnLast), state, EVIDENCE);
    expect(r.state.conceptIndex).toBe(2);
    expect(r.replies[1]).toContain("מבחן היחידה");
  });

  it("mission phase without a mission on the concept recovers as a normal turn", async () => {
    const d = deps("תשובה");
    const state: SessionState = { ...missionState(), conceptIndex: 1 }; // c2 has no mission
    const r = await handleTurn(d, ctx, exam, state, "שאלה כלשהי");
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.replies).toHaveLength(1);
  });

  it("old persisted states without missionAttempts parse with the default", () => {
    const legacy = {
      phase: "quizzing",
      conceptIndex: 0,
      mcqIndex: 0,
      examAnswers: [],
      warmupQueue: [],
      reteachCount: 1,
    };
    const s = parseState(legacy);
    expect(s.missionAttempts).toBe(0);
    expect(s.reteachCount).toBe(1);
  });
});
