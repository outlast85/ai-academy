// Per-user daily message cap (spec §8 cost control; value + copy are owner
// decisions 2026-07-21). Counts messages the STUDENT sends — never tutor
// replies — across all of the user's sessions, resetting at Israel midnight.

export const CAP_MESSAGE = "הגעת למגבלה היומית — נתראה מחר!";

export function dailyCap(env: Record<string, string | undefined>): number {
  const n = Number.parseInt(env.TUTOR_DAILY_CAP ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : 200;
}

/** The UTC instant of the most recent midnight in Asia/Jerusalem (DST-safe:
 * derived from the wall-clock offset Intl reports for the given instant). */
export function israelMidnight(now: Date): Date {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jerusalem",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
  const elapsedMs =
    ((get("hour") * 60 + get("minute")) * 60 + get("second")) * 1000 + now.getMilliseconds();
  return new Date(now.getTime() - elapsedMs);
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
