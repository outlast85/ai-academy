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

export const TEACHER_VERSION = 11;

export const QUIZ_OFFER = "שאלות, או שנעבור לבדיקה?";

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
    "7. כשעונים על שאלת תלמיד — קצר וישיר. קודם התשובה, אחר כך ההסבר.",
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

export function buildReteachPrompt(
  concept: { title: string; teachingNotes: string },
  wrongOptionText: string,
  attempt: number = 1,
): string {
  return [
    `התלמיד ענה לא נכון על שאלה במושג "${concept.title}" — הוא בחר: "${wrongOptionText}".`,
    "חומר הלימוד:",
    concept.teachingNotes,
    `${reteachMethod(attempt)} בלי אנלוגיות. אל תנזוף.`,
  ].join("\n\n");
}

export function buildAnswerPrompt(
  concept: { title: string; teachingNotes: string },
  question: string,
): string {
  return [
    `התלמיד שאל: "${question}"`,
    `אתם באמצע המושג "${concept.title}". חומר הלימוד:`,
    concept.teachingNotes,
    "ענה קצר ולעניין מתוך החומר בלבד. אם התשובה לא בחומר — אמור זאת בכנות והצע להמשיך.",
  ].join("\n\n");
}
