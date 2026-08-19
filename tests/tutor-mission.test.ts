import { describe, it, expect, vi } from "vitest";
import { gotoConcept, handleTurn, startTurn, type TutorCtx } from "@/lib/engine/tutor";
import { buildExam } from "@/lib/engine/examiner";
import { initialState, parseState, type SessionState } from "@/lib/engine/state";
import type { Unit } from "@/lib/content/schema";

// v15 (testing model v2, owner 2026-08-19): the per-concept check is gone, so a
// mission fires RIGHT AFTER its lesson — it is the concept's only gate. Passing
// it is the concept's pass moment (mission_passed + concept_passed).
const CONTINUE_HINT = 'כשתהיה מוכן להמשיך — כתוב "נמשיך" 🙂';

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

function missionState(attempts = 0): SessionState {
  return { ...initialState(), phase: "mission", missionAttempts: attempts };
}

const EVIDENCE = "```\nבקשה: כתוב משפט\nתשובה 1: א\nתשובה 2: ב\n```";

describe("mission entry", () => {
  it("the mission fires right after the lesson — no check in between (v15)", async () => {
    const d = deps("שיעור על ראשון");
    const r = await startTurn(d, ctx, initialState());
    expect(r.state.phase).toBe("mission");
    expect(r.state.conceptIndex).toBe(0);
    expect(r.state.missionAttempts).toBe(0);
    expect(r.replies).toHaveLength(2);
    expect(r.replies[0]).toBe("שיעור על ראשון"); // the lesson
    expect(r.replies[1]).toContain("משימה");     // ...then the brief, as its own bubble
    expect(r.replies[1]).toContain(mission.task);
    expect(r.replies[1]).toContain(mission.evidencePrompt);
    expect(r.replies[1]).not.toBe(CONTINUE_HINT); // the mission replaces the continue-hint
    expect(r.effects).toEqual([]);
    expect(d.gen).toHaveBeenCalledTimes(1); // only the lesson — the brief is engine-rendered
  });

  it("continuing INTO a mission concept teaches it and fires the mission", async () => {
    const missionOnSecond = {
      ...unit,
      concepts: [{ ...unit.concepts[0], mission: undefined }, { ...unit.concepts[1], mission }],
    } as unknown as Unit;
    const d = deps("שיעור על שני");
    const state: SessionState = { ...initialState(), phase: "quiz_offer" };
    const r = await handleTurn(d, { ...ctx, unit: missionOnSecond }, exam, state, "נמשיך");
    expect(r.state.phase).toBe("mission");
    expect(r.state.conceptIndex).toBe(1);
    expect(r.replies[0]).toBe("שיעור על שני");
    expect(r.replies[1]).toContain(mission.task);
    expect(r.effects).toEqual([{ kind: "concept_passed", conceptId: "c1" }]);
  });

  it("a concept WITHOUT a mission just gets the continue-hint", async () => {
    const d = deps("שיעור על שני");
    const state: SessionState = { ...initialState(), phase: "quiz_offer", conceptIndex: 1 };
    const r = await handleTurn(d, ctx, exam, { ...state, conceptIndex: 0 }, "נמשיך");
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.state.conceptIndex).toBe(1);
    expect(r.replies).toEqual(["שיעור על שני", CONTINUE_HINT]);
  });
});

describe("mission evidence", () => {
  it("fenced evidence + PASS verdict passes the mission AND the concept", async () => {
    const d = deps();
    d.gen
      .mockResolvedValueOnce("PASS\nשתי התשובות שונות — מצוין.") // verifier
      .mockResolvedValueOnce("שיעור על המושג הבא"); // next teach
    const r = await handleTurn(d, ctx, exam, missionState(), EVIDENCE);
    expect(r.state.phase).toBe("quiz_offer"); // next lesson delivered, awaiting «נמשיך»
    expect(r.state.conceptIndex).toBe(1);
    expect(r.state.missionAttempts).toBe(0);
    expect(r.replies[0]).toContain("המשימה הושלמה");
    expect(r.replies[0]).toContain("שתי התשובות שונות");
    expect(r.replies[1]).toBe("שיעור על המושג הבא");
    expect(r.replies[2]).toBe(CONTINUE_HINT);
    // v15: lesson + mission complete = the concept's pass moment.
    expect(r.effects).toEqual([
      { kind: "mission_passed", conceptId: "c1" },
      { kind: "concept_passed", conceptId: "c1" },
    ]);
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
    expect(r.effects).toEqual([
      { kind: "mission_passed", conceptId: "c1" },
      { kind: "concept_passed", conceptId: "c1" },
    ]);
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
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.state.conceptIndex).toBe(1);
    expect(r.replies[0]).toContain("רשמתי לחזור על המושג הזה");
    expect(r.replies[0]).toContain("שיעור על המושג הבא");
    expect(r.replies[1]).toBe(CONTINUE_HINT);
    // A skipped mission is the ONLY way «נמשיך» still logs debt in v15.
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

describe("missions during a review (student navigation)", () => {
  it("reviewing a passed mission concept re-teaches it WITHOUT re-gating the mission", async () => {
    const d = deps("שיעור רענון");
    // Frontier sits on c2; the student jumps back to c1, whose mission is done.
    const state: SessionState = { ...initialState(), phase: "quiz_offer", conceptIndex: 1 };
    const r = await gotoConcept(d, ctx, state, 0);
    expect(r.replies).toHaveLength(3);
    expect(r.replies[0]).toContain("מושג עם משימה"); // the review banner
    expect(r.replies[1]).toBe("שיעור רענון");        // the lesson
    expect(r.replies[2]).toBe(CONTINUE_HINT);         // ...and the continue-hint, NOT the brief
    expect(r.replies.join("\n")).not.toContain(mission.task);
    expect(r.state.phase).toBe("quiz_offer"); // NOT "mission"
    expect(r.state.reviewReturnIndex).toBe(1);
    expect(r.effects).toEqual([]);
  });

  it("«נמשיך» out of that review returns to the frontier with no effects — no phantom skip debt", async () => {
    const d = deps("שיעור חזית");
    const reviewing: SessionState = { ...initialState(), phase: "quiz_offer", conceptIndex: 0, reviewReturnIndex: 1 };
    const r = await handleTurn(d, ctx, exam, reviewing, "נמשיך");
    expect(r.replies[0]).toContain("חוזרים לאיפה שהיינו"); // REVIEW_SKIPPED
    expect(r.replies[0]).toContain("שיעור חזית");           // the frontier concept, re-taught
    expect(r.replies[1]).toBe(CONTINUE_HINT);
    expect(r.state.conceptIndex).toBe(1);
    expect(r.state.reviewReturnIndex).toBeNull();
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.effects).toEqual([]); // the mission was already earned at the frontier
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
    expect(r.effects).toEqual([
      { kind: "mission_passed", conceptId: "c2" },
      { kind: "concept_passed", conceptId: "c2" },
    ]);
  });

  it("mission phase without a mission on the concept recovers as a normal turn", async () => {
    const d = deps("תשובה");
    const state: SessionState = { ...missionState(), conceptIndex: 1 }; // c2 has no mission
    const r = await handleTurn(d, ctx, exam, state, "שאלה כלשהי");
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.replies).toEqual(["תשובה", CONTINUE_HINT]);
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
