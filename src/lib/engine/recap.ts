import type { TextGen } from "../ai/models";
import type { Unit } from "../content/schema";
import { stalestPassed } from "../progress";

const DAY_MS = 24 * 60 * 60 * 1000;

export function needsRecap(lastActiveAt: Date, now: Date): boolean {
  return now.getTime() - lastActiveAt.getTime() > DAY_MS;
}

export function gapDays(lastActiveAt: Date, now: Date): number {
  return Math.floor((now.getTime() - lastActiveAt.getTime()) / DAY_MS);
}

const RECAP_SYSTEM = [
  "אתה המורה של AI Academy. תלמיד חוזר אחרי הפסקה.",
  "כתוב תזכורת חמה וקצרה בעברית על מה שכבר למד, מתוך חומר הלימוד שקיבלת בלבד. בלי לבחון אותו עכשיו.",
].join("\n");

export async function buildRecap(
  deps: { gen: TextGen },
  opts: {
    unit: Unit;
    passedRows: Array<{ conceptId: string; lastReviewedAt: Date }>;
    openDebtIds: string[];
    gapDays: number;
  },
): Promise<{ reply: string; warmupQueue: string[] }> {
  if (opts.passedRows.length === 0 && opts.openDebtIds.length === 0) {
    return { reply: "ברוכים השבים! ממשיכים מאיפה שעצרנו.", warmupQueue: [] };
  }

  const passedIds = new Set(opts.passedRows.map((r) => r.conceptId));
  const passedNotes = opts.unit.concepts
    .filter((c) => passedIds.has(c.id))
    .map((c) => `${c.title}: ${c.teachingNotes}`)
    .join("\n\n");

  const depth =
    opts.gapDays >= 7
      ? "עברו יותר משבוע — תן ריענון מפורט (עד חמש שורות)."
      : "ההפסקה קצרה — שתי שורות מספיקות.";

  const reply = await deps.gen({
    system: RECAP_SYSTEM,
    turns: [
      {
        role: "user",
        content: `התלמיד חזר אחרי ${opts.gapDays} ימים. ${depth}\n\nמה שכבר למד:\n${passedNotes || "(עדיין כלום ביחידה הזו)"}`,
      },
    ],
  });

  const debtFirst = opts.openDebtIds.slice(0, 2);
  const stalest = stalestPassed(opts.passedRows, 2 - debtFirst.length);
  return { reply, warmupQueue: [...debtFirst, ...stalest].slice(0, 2) };
}
