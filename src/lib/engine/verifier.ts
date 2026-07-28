import type { TextGen } from "../ai/models";
import type { Mission } from "../content/schema";

/** Evidence the student submits for a mission. Tagged union so image evidence
 * (screenshot upload → vision check) can be ADDED later without touching the
 * text path — the seam is this type + verifyEvidence's signature. */
export type Evidence = { kind: "text"; content: string };

export type MissionVerdict = { passed: boolean; feedback: string };

// Fresh-context like the examiner: the verifier sees ONLY the mission and the
// pasted evidence — never chat history — so it can't be talked into a pass.
const VERIFIER_SYSTEM = [
  "אתה בודק משימות עצמאי של AI Academy. אתה מקבל רק את הגדרת המשימה, את כללי הבדיקה ואת הראיות שהתלמיד הדביק — בלי היסטוריית שיחה.",
  "ראיות = פלט אמיתי מהכלי (טקסט שהודבק כמו שהוא). תיאור מילולי של \"עשיתי את זה\" בלי פלט — נכשל.",
  "שפוט רק לפי כללי הבדיקה. אל תמציא דרישות שלא כתובות בהם.",
  "פורמט התשובה, בדיוק כך: שורה ראשונה PASS אם הראיות עומדות בכללי הבדיקה, או FAIL אם לא. אחר כך משוב קצר בעברית — מה היה טוב, ומה חסר אם נכשל. בלי נזיפות, בלי אנלוגיות.",
].join("\n");

export function buildVerifierPrompt(mission: Mission, evidence: Evidence): string {
  return [
    `המשימה (בכלי: ${mission.tool}):`,
    mission.task,
    "כללי הבדיקה:",
    mission.verificationNotes,
    "הראיות שהתלמיד הגיש:",
    evidence.content,
  ].join("\n\n");
}

const FALLBACK_FAIL_FEEDBACK =
  "לא הצלחתי לאשר את הראיות. ודא שהדבקת את הפלט המלא מהכלי, ונסה שוב.";

/** Deterministic, fail-closed parse: only an explicit PASS on the first line
 * passes; anything else — FAIL, garbage, an empty reply — grades as a fail. */
export function parseVerdict(raw: string): MissionVerdict {
  const lines = raw.trim().split("\n");
  const first = (lines[0] ?? "").trim().toUpperCase();
  const feedback = lines.slice(1).join("\n").trim();
  if (first === "PASS" || first.startsWith("PASS ")) {
    return { passed: true, feedback: feedback || "כל הכבוד — הראיות עומדות בדרישות המשימה." };
  }
  if (first === "FAIL" || first.startsWith("FAIL ")) {
    return { passed: false, feedback: feedback || FALLBACK_FAIL_FEEDBACK };
  }
  return { passed: false, feedback: FALLBACK_FAIL_FEEDBACK };
}

export async function verifyEvidence(
  deps: { gen: TextGen },
  mission: Mission,
  evidence: Evidence,
): Promise<MissionVerdict> {
  const raw = await deps.gen({
    system: VERIFIER_SYSTEM,
    turns: [{ role: "user", content: buildVerifierPrompt(mission, evidence) }],
  });
  return parseVerdict(raw);
}
