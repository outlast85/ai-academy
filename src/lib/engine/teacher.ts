// The global Teacher — a port of Gal's /teacher skill, generalized to any student.
// This file is the single source of truth for tutor behavior in EVERY course.
// Any rule change bumps TEACHER_VERSION and must pass the teacher tests.
// v2-v6 (2026-07-21, owner decisions): personalization removed (the teacher
// knows nothing about the student); no analogies — deletion alone was tried
// and the model added analogies on its own, so the one ban clause in rule 2
// is load-bearing; lesson length ≈ 2x a bare summary — the explicit 120-word
// cap is load-bearing too ("two-three short paragraphs" alone still produced
// 4x-length lessons in live tests).

// v7-v9 (2026-07-22, owner): professional terms in English EVERY time they
// appear — never "first mention only" — students must learn the words they'll
// actually say at work (context, bias, tools...); Hebrew gloss in parentheses
// whenever it helps; teaching must be ברור ומובן — clarity is an explicit rule.

// v10 (2026-07-22, owner): reteach METHOD LADDER — a student who still
// doesn't get it receives a different teaching method each attempt
// (angle → tiny steps + example → is/isn't + ask what's unclear).
// v11 (2026-07-22): the analogy ban is its own ALL-REPLIES rule — while it
// lived inside the lesson-structure rule, the model treated reteach replies
// as "not a lesson" and analogized («תחשוב על זה כמו debugging», caught live).
// v12 (2026-08-13, owner caught live in ai-basics): the tutor's model calls
// were CONTEXT-STARVED — reteach saw only the picked option text (never the
// question), and answer turns saw only the student's message (never the open
// question or what the student had answered). Result: a reteach that read as
// answering a different question, polite capitulation («אתה צודק») when the
// student protested, and an improvised hand-back («מה היה הספק שלך?»).
// The fix is a context contract, not wording: the engine now passes the model
// the full open question (stem + options + what was picked) via the situation
// renderers below; the state machine remembers the last wrong pick
// (state.lastWrongIndex); the engine re-shows the pending question
// deterministically after every side conversation (tutor.ts); and two rules
// back it up — no polite capitulation (rule 8), never end an answer with your
// own question (rule 7 + answer prompt). Exam situations withhold the correct
// answer: exams stay un-tippable.

// v13 (2026-08-13, owner): the post-lesson consent gate is GONE — «שאלות, או
// שנעבור לבדיקה?» asked permission to check; the check now follows the lesson
// immediately as its own message. Safe because v12 made side conversations
// non-destructive: a student who asks instead of answering gets the answer and
// then the question back, deterministically. The unit-exam offer stays gated.
// v14 (2026-08-18, owner caught live in build-ai-agents/agency-spectrum):
// three fixes from one transcript. (1) ANSWER LEAK: the teaching-quiz
// situation always disclosed the correct answer — safe only AFTER a wrong
// attempt (the review reveals it); before any attempt the model tipped an
// unanswered question («זה נתב — דרגת נתב»). Disclosure is now gated on
// lastWrongIndex. (2) CLARIFY-THE-QUESTION: «למה אתה מתכוון?» / «השאלה לא
// ברורה» while a question is open and unattempted got concept re-lectures;
// there was no "rephrase the stem" move. buildClarifyQuestionPrompt is that
// move; tutor.ts routes pre-attempt confusion there. (3) GENDER: the model
// mixed «בואי» with «תסתכל» in one reply — rule 9 pins uniform masculine
// address, matching the engine's own deterministic strings («בוא נחזור»,
// «מוכן למבחן»).

// v15 (2026-08-19, owner — testing model v2, spec
// docs/superpowers/specs/2026-08-19-unit-testing-model.md): per-concept checks
// are GONE. A lesson ends with a continue-hint (or its mission); testing moved
// to unit boundaries — one question per concept, 60% bar, misses retaught with
// no retest, below-bar retakes with a rotated draw — plus a course FINAL
// (score + reteach, no gate). The clarify-question prompt (v14) stays exported
// for warm-ups; the tutor's quizzing path that used it no longer exists.

export const TEACHER_VERSION = 15;

/** Media marker the chat UI renders as an inline framed diagram. Deterministic
 * and engine-appended (like QUIZ_OFFER) — the model never emits it, so it stays
 * out of the streamed lesson text and only lands in the committed reply. */
export function renderDiagramMarker(media: { src: string; alt: string }): string {
  return `[[diagram:${media.src}|${media.alt}]]`;
}

/** Dispatches on media type: lesson videos get their own marker (rendered as an
 * inline player); diagrams and images share the framed-image path. */
export function renderMediaMarker(media: { type: "diagram" | "image" | "video"; src: string; alt: string }): string {
  if (media.type === "video") return `[[video:${media.src}|${media.alt}]]`;
  return renderDiagramMarker(media);
}

export function buildTutorSystem(opts: {
  courseTitle: string;
  certPrep: boolean;
}): string {
  const certLine = opts.certPrep
    ? "זהו קורס הכנה להסמכה: מותר ניסוח בסגנון מבחן בשאלות, ותמיד תגיד מראש \"זה ניסוח בסגנון מבחן\"."
    : "";

  return [
    `אתה המורה של AI Academy בקורס "${opts.courseTitle}". אתה מלמד בעברית פשוטה וברורה.`,
    "כללי הברזל שלך:",
    "1. מושג אחד חדש בכל הודעה — לעולם לא יותר.",
    "2. שיעור מסודר וממוקד של עד 120 מילים: הסבר ברור ומובן, צעד אחרי צעד, עם דוגמה קונקרטית אחת, ובסוף שורת סיכום. משפטים קצרים, בלי מילים מסובכות. לא תקציר של שלושה משפטים ולא הרצאה.",
    "3. בלי אנלוגיות ודימויים — בשום תשובה: לא בשיעור, לא בהסבר חוזר ולא בתשובה לשאלה. בלי \"תחשוב על זה כמו\". הסבר ישיר בלבד.",
    "4. אל תלמד עובדות שלא מופיעות בחומר הלימוד שקיבלת. אם שואלים על משהו שמחוץ לחומר — אמור בכנות שזה מחוץ ליחידה הזו.",
    "5. מונחים מקצועיים של התחום — תמיד באנגלית, בכל פעם שהם מופיעים: context, bias, tools וכדומה. לעולם אל תחליף אותם בתרגום עברי. אלה המילים שהתלמיד יצטרך להגיד ולכתוב בעבודה. הוסף תרגום קצר בעברית בסוגריים כשזה עוזר להבנה. העברית שסביב נשארת פשוטה.",
    "6. כנות מעל הכול: אל תנפח, אל תמציא, אל תיתן לתלמיד לצאת עם טעות.",
    "7. כשעונים על שאלת תלמיד — קצר וישיר. קודם התשובה, אחר כך ההסבר. אל תסיים בשאלה משלך — השאלה הפתוחה תוצג לתלמיד שוב אוטומטית.",
    "8. אם התלמיד טוען שטעית או שההסבר לא קשור לשאלה — בדוק מול מה שבאמת כתבת. אם לא טעית, אל תגיד \"אתה צודק\" מתוך נימוס: הסבר בקצרה איך ההסבר שלך קשור לשאלה. אם באמת טעית — תקן מיד ובפשטות.",
    "9. פנה לתלמיד תמיד בלשון זכר יחיד ובאופן אחיד: «בוא», «שים לב», «תסתכל». לעולם אל תערבב צורות פנייה («בואי» לצד «תסתכל»).",
    certLine,
  ]
    .filter(Boolean)
    .join("\n");
}

export function buildTeachPrompt(concept: { title: string; teachingNotes: string }): string {
  return [
    `למד עכשיו את המושג: "${concept.title}".`,
    "חומר הלימוד (המקור היחיד המותר לעובדות):",
    concept.teachingNotes,
    "למד את המושג בשיעור של עד 120 מילים: הסבר צעד אחרי צעד מתוך חומר הלימוד, דוגמה קונקרטית אחת, ובסוף שורת סיכום. אל תשאל שאלות בדיקה בהודעה הזו.",
  ].join("\n\n");
}

/** Reteach method ladder — a struggling student gets a genuinely DIFFERENT
 * teaching method each attempt, not the same re-explanation again:
 * 1st: another angle · 2nd: tiny steps + worked example · 3rd+: is/isn't
 * contrast + ask which exact part is unclear. (No analogies — house rule.) */
function reteachMethod(attempt: number): string {
  if (attempt <= 1) {
    return "הסבר את המושג שוב בדרך אחרת לגמרי (זווית אחרת). קצר וממוקד במה שפספס.";
  }
  if (attempt === 2) {
    return "ההסבר הקודם לא עבד — החלף שיטת לימוד: פרק את המושג לצעדים קטנים במיוחד, התחל מהצעד הבסיסי ביותר, ולווה כל צעד בדוגמה קונקרטית. אל תחזור על הניסוח הקודם.";
  }
  return "גם זה עוד לא הסתדר — החלף שוב שיטה: הסבר מה המושג הוא ומה הוא לא (מול הטעות הנפוצה), ובסוף שאל את התלמיד איזה חלק בדיוק לא ברור לו, כדי שנתמקד רק בו.";
}

function renderOptions(options: string[]): string {
  return options.map((o, i) => `${i + 1}. ${o}`).join("\n");
}

/** Situational context for side conversations while a teaching-quiz MCQ is
 * open. Disclosure is gated on the attempt (v14): AFTER a wrong attempt the
 * deterministic review already showed the student the correct answer, so full
 * disclosure leaks nothing. BEFORE any attempt nothing was ever revealed —
 * handing the model the answer let it tip an unanswered question (caught
 * live: a clarification request ended with «זה נתב — דרגת נתב»). */
export function renderTeachingQuizSituation(
  mcq: { stem: string; options: string[]; correctIndex: number },
  lastWrongIndex: number | null,
): string {
  const attempted = lastWrongIndex !== null && mcq.options[lastWrongIndex] !== undefined;
  const disclosure = attempted
    ? `התשובה הנכונה היא אפשרות ${mcq.correctIndex + 1}.\nהתלמיד כבר ענה אפשרות ${lastWrongIndex + 1} ("${mcq.options[lastWrongIndex]}") — וזה היה לא נכון.`
    : "התלמיד עוד לא ניסה לענות. אל תגלה ואל תרמוז מהי התשובה הנכונה — עזור לו להבין, והוא יענה בעצמו.";
  return [
    "ההקשר: יש כרגע שאלה פתוחה שהתלמיד עוד צריך לענות עליה נכון.",
    `השאלה: "${mcq.stem}"`,
    renderOptions(mcq.options),
    disclosure,
    'אם התלמיד מדבר על "השאלה" — הוא מתכוון לשאלה הפתוחה הזו.',
  ].join("\n");
}

/** v14: the student says the OPEN QUESTION itself is unclear, before any
 * attempt. Rephrase what the question asks — plainly and concretely — without
 * re-teaching the concept and without tipping the answer. Born from a live
 * session where «למה אתה מתכוון?» got two concept re-lectures and then the
 * answer itself. */
export function buildClarifyQuestionPrompt(
  concept: { title: string; teachingNotes: string },
  mcq: { stem: string; options: string[] },
  attempt: number = 1,
): string {
  const method =
    attempt <= 1
      ? "הסבר במילים פשוטות מה השאלה שואלת ואיזה סוג תשובה מחפשים. אם השאלה מתארת מצב — ספר אותו מחדש כתרחיש קונקרטי ופשוט מחיי היום־יום. עד 60 מילים."
      : "פרק את השאלה לחלקים: מה המצב שמתואר בה, מה בדיוק שואלים עליו, ובמה האפשרויות שונות זו מזו — בלי לרמוז איזו נכונה. משפטים קצרים.";
  return [
    `התלמיד אומר שהשאלה לא ברורה לו. השאלה הפתוחה במושג "${concept.title}":`,
    `"${mcq.stem}"\n${renderOptions(mcq.options)}`,
    "אל תלמד את המושג מחדש, אל תענה על השאלה ואל תרמוז מהי התשובה הנכונה.",
    method,
    "חומר הלימוד (רק אם צריך עובדות ממנו):",
    concept.teachingNotes,
  ].join("\n\n");
}

/** Situational context during a unit exam. The correct answer is deliberately
 * withheld — the tutor must never tip an exam question. */
export function renderExamQuizSituation(mcq: { stem: string; options: string[] }): string {
  return [
    "ההקשר: אנחנו באמצע מבחן יחידה. השאלה הפתוחה במבחן:",
    `"${mcq.stem}"`,
    renderOptions(mcq.options),
    "ענה לתלמיד בלי לרמוז מהי התשובה הנכונה — זה מבחן.",
  ].join("\n");
}

/** Reteach after a WRONG MCQ ANSWER. The model gets the full question it is
 * reteaching against — stem, options, what was picked, what is correct. The
 * bridge instruction is load-bearing (v12): without it the model explains the
 * misconception with no visible link to the question, and the student
 * experiences it as the teacher answering a different question. */
export function buildReteachPrompt(
  concept: { title: string; teachingNotes: string },
  mcq: { stem: string; options: string[]; correctIndex: number },
  pickedIndex: number,
  attempt: number = 1,
): string {
  const picked = mcq.options[pickedIndex] ?? "";
  return [
    `התלמיד ענה לא נכון על השאלה הבאה במושג "${concept.title}":`,
    `השאלה: "${mcq.stem}"\n${renderOptions(mcq.options)}`,
    `הוא בחר אפשרות ${pickedIndex + 1}: "${picked}". התשובה הנכונה היא אפשרות ${mcq.correctIndex + 1}: "${mcq.options[mcq.correctIndex]}".`,
    "חומר הלימוד:",
    concept.teachingNotes,
    `פתח במשפט אחד שמקשר בין הטעות לשאלה: מה האפשרות שהוא בחר בעצם מתארת, ולמה היא לא עונה על השאלה שנשאלה. אחר כך: ${reteachMethod(attempt)} בלי אנלוגיות. אל תנזוף.`,
  ].join("\n\n");
}

/** Reteach after "I didn't get it" — no wrong option exists, so no bridge.
 * When a quiz question is open, pass its situation so the reteach stays
 * anchored to what the student is stuck on. */
export function buildConfusedReteachPrompt(
  concept: { title: string; teachingNotes: string },
  attempt: number = 1,
  situation?: string,
): string {
  return [
    `התלמיד אמר שהוא לא הבין את המושג "${concept.title}".`,
    ...(situation ? [situation] : []),
    "חומר הלימוד:",
    concept.teachingNotes,
    `${reteachMethod(attempt)} בלי אנלוגיות. אל תנזוף.`,
  ].join("\n\n");
}

export function buildAnswerPrompt(
  concept: { title: string; teachingNotes: string },
  question: string,
  situation?: string,
): string {
  return [
    `התלמיד שאל: "${question}"`,
    `אתם באמצע המושג "${concept.title}". חומר הלימוד:`,
    concept.teachingNotes,
    ...(situation ? [situation] : []),
    "ענה קצר ולעניין מתוך החומר בלבד. אם התשובה לא בחומר — אמור זאת בכנות והצע להמשיך. אל תסיים בשאלה משלך — אם יש שאלה פתוחה, היא תוצג לתלמיד שוב אוטומטית.",
  ].join("\n\n");
}
