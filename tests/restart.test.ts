import { describe, it, expect, vi } from "vitest";
import { restartCourse } from "@/lib/restart";

function fakeDb(sessionIds: string[]) {
  return {
    chatSession: {
      findMany: vi.fn().mockResolvedValue(sessionIds.map((id) => ({ id }))),
      deleteMany: vi.fn().mockResolvedValue({ count: sessionIds.length }),
    },
    chatMessage: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    conceptProgress: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    debtItem: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    missionProgress: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    unitExamResult: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
  };
}

describe("restartCourse — the only learning-data deleter in the app", () => {
  it("wipes messages, sessions, and every progress table scoped to (user, course)", async () => {
    const db = fakeDb(["s1", "s2"]);
    await restartCourse(db, "user1", "course-a");
    const scope = { userId: "user1", courseSlug: "course-a" };
    expect(db.chatMessage.deleteMany).toHaveBeenCalledWith({ where: { sessionId: { in: ["s1", "s2"] } } });
    expect(db.chatSession.deleteMany).toHaveBeenCalledWith({ where: scope });
    expect(db.conceptProgress.deleteMany).toHaveBeenCalledWith({ where: scope });
    expect(db.debtItem.deleteMany).toHaveBeenCalledWith({ where: scope });
    expect(db.missionProgress.deleteMany).toHaveBeenCalledWith({ where: scope });
    expect(db.unitExamResult.deleteMany).toHaveBeenCalledWith({ where: scope });
  });

  it("skips the message wipe when the course has no sessions, but still clears progress", async () => {
    const db = fakeDb([]);
    await restartCourse(db, "user1", "course-a");
    expect(db.chatMessage.deleteMany).not.toHaveBeenCalled();
    expect(db.conceptProgress.deleteMany).toHaveBeenCalled();
  });
});
