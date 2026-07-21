// Per-user daily message cap (spec §8 cost control; value + copy are owner
// decisions 2026-07-21). Counts messages the STUDENT sends — never tutor
// replies — across all of the user's sessions, resetting at Israel midnight.

export const CAP_MESSAGE = "הגעת למגבלה היומית — נתראה מחר!";

export function dailyCap(env: Record<string, string | undefined>): number {
  const n = Number.parseInt(env.TUTOR_DAILY_CAP ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : 200;
}

function jerusalemParts(utc: Date): { year: number; month: number; day: number; offsetMs: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jerusalem",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(utc);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  // Wall-clock minus instant = the zone's UTC offset at this instant (second precision suffices).
  const offsetMs = asUtc - Math.floor(utc.getTime() / 1000) * 1000;
  return { year: get("year"), month: get("month"), day: get("day"), offsetMs };
}

/** The UTC instant of the most recent midnight in Asia/Jerusalem. DST-safe
 * including the transition days themselves: the calendar date is taken in
 * the zone, and its 00:00 wall-clock is resolved to UTC with the offset in
 * force AT that midnight (two-pass lookup — Israel's transitions happen at
 * 02:00 local, never near midnight, so the second pass always converges). */
export function israelMidnight(now: Date): Date {
  const today = jerusalemParts(now);
  const localMidnightAsUtc = Date.UTC(today.year, today.month - 1, today.day);
  const guess = new Date(localMidnightAsUtc - today.offsetMs);
  return new Date(localMidnightAsUtc - jerusalemParts(guess).offsetMs);
}

export type CapDb = {
  chatMessage: {
    count: (args: {
      where: { role: string; createdAt: { gte: Date }; session: { userId: string } };
    }) => Promise<number>;
  };
};

export async function isCapped(db: CapDb, userId: string, now: Date, cap: number): Promise<boolean> {
  const count = await db.chatMessage.count({
    where: { role: "user", createdAt: { gte: israelMidnight(now) }, session: { userId } },
  });
  return count >= cap;
}
