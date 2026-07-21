import { describe, it, expect } from "vitest";
import { CAP_MESSAGE, dailyCap, israelMidnight, isCapped } from "@/lib/cap";

describe("dailyCap", () => {
  it("defaults to 200", () => expect(dailyCap({})).toBe(200));
  it("reads TUTOR_DAILY_CAP", () => expect(dailyCap({ TUTOR_DAILY_CAP: "50" })).toBe(50));
  it("ignores junk values", () => {
    expect(dailyCap({ TUTOR_DAILY_CAP: "abc" })).toBe(200);
    expect(dailyCap({ TUTOR_DAILY_CAP: "-5" })).toBe(200);
  });
});

describe("israelMidnight", () => {
  it("summer (UTC+3): 10:00Z on Jul 21 → midnight is Jul 20 21:00Z", () => {
    const m = israelMidnight(new Date("2026-07-21T10:00:00.000Z"));
    expect(m.toISOString()).toBe("2026-07-20T21:00:00.000Z");
  });
  it("winter (UTC+2): 10:00Z on Jan 15 → midnight is Jan 14 22:00Z", () => {
    const m = israelMidnight(new Date("2026-01-15T10:00:00.000Z"));
    expect(m.toISOString()).toBe("2026-01-14T22:00:00.000Z");
  });
  it("just after local midnight: 21:30Z Jul 20 (00:30 IL Jul 21) → Jul 20 21:00Z", () => {
    const m = israelMidnight(new Date("2026-07-20T21:30:00.000Z"));
    expect(m.toISOString()).toBe("2026-07-20T21:00:00.000Z");
  });
  it("spring-forward day (2026-03-27, 23h day): midnight is Mar 26 22:00Z", () => {
    const m = israelMidnight(new Date("2026-03-27T07:00:00.000Z"));
    expect(m.toISOString()).toBe("2026-03-26T22:00:00.000Z");
  });
  it("fall-back day (2026-10-25, 25h day): midnight is Oct 24 21:00Z", () => {
    const m = israelMidnight(new Date("2026-10-25T12:00:00.000Z"));
    expect(m.toISOString()).toBe("2026-10-24T21:00:00.000Z");
  });
});

describe("isCapped", () => {
  const now = new Date("2026-07-21T10:00:00.000Z");
  function fakeDb(count: number, calls: unknown[] = []) {
    return {
      chatMessage: {
        count: async (args: unknown) => {
          calls.push(args);
          return count;
        },
      },
    };
  }
  it("under the cap → false, counts only today's user messages for this user", async () => {
    const calls: unknown[] = [];
    expect(await isCapped(fakeDb(199, calls), "u1", now, 200)).toBe(false);
    expect(calls[0]).toEqual({
      where: {
        role: "user",
        createdAt: { gte: new Date("2026-07-20T21:00:00.000Z") },
        session: { userId: "u1" },
      },
    });
  });
  it("at the cap → true", async () => expect(await isCapped(fakeDb(200), "u1", now, 200)).toBe(true));
});

it("cap message is the exact owner-approved copy", () => {
  expect(CAP_MESSAGE).toBe("הגעת למגבלה היומית — נתראה מחר!");
});
