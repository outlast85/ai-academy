import { describe, it, expect, vi } from "vitest";
import { getOrCreateSession, hasMessages, loadMessages, persistTurn } from "@/lib/chat-session";
import { initialState } from "@/lib/engine/state";

const now = new Date("2026-07-21T10:00:00.000Z");

describe("getOrCreateSession", () => {
  it("upserts on the composite key and returns the row", async () => {
    const row = { id: "s1", state: null, lastActiveAt: now, createdAt: now };
    const upsert = vi.fn().mockResolvedValue(row);
    const db = { chatSession: { upsert }, chatMessage: { findMany: vi.fn(), findFirst: vi.fn() } };
    expect(await getOrCreateSession(db, "u1", "course", "unit1")).toBe(row);
    expect(upsert).toHaveBeenCalledWith({
      where: { userId_courseSlug_unitId: { userId: "u1", courseSlug: "course", unitId: "unit1" } },
      update: {},
      create: { userId: "u1", courseSlug: "course", unitId: "unit1" },
    });
  });
});

describe("hasMessages / loadMessages", () => {
  it("hasMessages is true when findFirst returns a row", async () => {
    const db = {
      chatSession: { upsert: vi.fn() },
      chatMessage: { findMany: vi.fn(), findFirst: vi.fn().mockResolvedValue({ id: "m1" }) },
    };
    expect(await hasMessages(db, "s1")).toBe(true);
  });
  it("loadMessages orders by createdAt ascending", async () => {
    const findMany = vi.fn().mockResolvedValue([{ role: "tutor", content: "היי" }]);
    const db = { chatSession: { upsert: vi.fn() }, chatMessage: { findMany, findFirst: vi.fn() } };
    expect(await loadMessages(db, "s1")).toEqual([{ role: "tutor", content: "היי" }]);
    expect(findMany).toHaveBeenCalledWith({
      where: { sessionId: "s1" },
      orderBy: { createdAt: "asc" },
      select: { role: true, content: true },
    });
  });
});

describe("persistTurn", () => {
  it("writes user + tutor rows with strictly increasing createdAt, then state + lastActiveAt", async () => {
    const createMany = vi.fn().mockResolvedValue({});
    const update = vi.fn().mockResolvedValue({});
    const db = { chatMessage: { createMany }, chatSession: { update } };
    const state = initialState();
    await persistTurn(db, "s1", "שאלה", ["תשובה א", "תשובה ב"], state, now);
    expect(createMany).toHaveBeenCalledWith({
      data: [
        { sessionId: "s1", role: "user", content: "שאלה", createdAt: new Date(now.getTime()) },
        { sessionId: "s1", role: "tutor", content: "תשובה א", createdAt: new Date(now.getTime() + 1) },
        { sessionId: "s1", role: "tutor", content: "תשובה ב", createdAt: new Date(now.getTime() + 2) },
      ],
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: { state, lastActiveAt: now },
    });
  });
  it("start turns have no user message", async () => {
    const createMany = vi.fn().mockResolvedValue({});
    const update = vi.fn().mockResolvedValue({});
    await persistTurn({ chatMessage: { createMany }, chatSession: { update } }, "s1", null, ["שיעור"], initialState(), now);
    expect(createMany.mock.calls[0][0].data).toEqual([
      { sessionId: "s1", role: "tutor", content: "שיעור", createdAt: new Date(now.getTime()) },
    ]);
  });
});
