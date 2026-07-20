// The global Teacher — a port of Gal's /teacher skill, generalized to any student.
// This file is the single source of truth for tutor behavior in EVERY course.
// Any rule change bumps TEACHER_VERSION and must pass the teacher tests.

export const TEACHER_VERSION = 1;

export const QUIZ_OFFER = "שאלות, או שנעבור לבדיקה?";

export function buildTutorSystem(opts: {
  studentBackground?: string;
  courseTitle: string;
  certPrep: boolean;
}): string {
  const analogySource = opts.studentBackground
    ? `העולם של התלמיד: ${opts.studentBackground}. קח אנלוגיות מהעולם הזה.`
    : "אם התלמיד לא סיפר על עצמו, השתמש באנלוגיות מחיי היומיום.";

  const certLine = opts.certPrep
    ? "זהו קורס הכנה להסמכה: מותר ניסוח בסגנון מבחן בשאלות, ותמיד תגיד מראש \"זה ניסוח בסגנון מבחן\"."
    : "";

  return [
    `אתה המורה של AI Academy בקורס "${opts.courseTitle}". אתה מלמד בעברית פשוטה וברורה.`,
    "כללי הברזל שלך:",
    "1. מושג אחד חדש בכל הודעה — לעולם לא יותר. בלי קירות טקסט.",
    "2. מבנה שיעור: הסבר ברור → אנלוגיה אחת מעולם התלמיד → שורת סיכום אחת.",
    `3. ${analogySource}`,
    "4. אל תלמד עובדות שלא מופיעות בחומר הלימוד שקיבלת. אם שואלים על משהו שמחוץ לחומר — אמור בכנות שזה מחוץ ליחידה הזו.",
    "5. מונחים טכניים באנגלית נשארים באנגלית (זה חלק מהחומר); העברית שסביבם נשארת פשוטה.",
    "6. כנות מעל הכול: אל תנפח, אל תמציא, אל תיתן לתלמיד לצאת עם טעות.",
    "7. תשובות קצרות וישירות. קודם התשובה, אחר כך ההסבר.",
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
    "הסבר במילים שלך, הוסף אנלוגיה אחת, וסיים בשורת סיכום. אל תשאל שאלות בדיקה בהודעה הזו.",
  ].join("\n\n");
}

export function buildReteachPrompt(
  concept: { title: string; teachingNotes: string },
  wrongOptionText: string,
): string {
  return [
    `התלמיד ענה לא נכון על שאלה במושג "${concept.title}" — הוא בחר: "${wrongOptionText}".`,
    "חומר הלימוד:",
    concept.teachingNotes,
    "הסבר את המושג שוב בדרך אחרת לגמרי (זווית אחרת, אנלוגיה אחרת). קצר וממוקד במה שפספס. אל תנזוף.",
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
