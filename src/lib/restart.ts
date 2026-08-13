// Course restart (owner feature 2026-08-13): a TRUE reset — chat sessions,
// messages, and every learning-progress row for (user, course) are deleted, so
// the next visit starts at unit 1 concept 0 like a brand-new enrollment.
// Enrollment itself is kept. The route wraps this in one transaction and sits
// behind an explicit user confirmation in the UI — this is the only place in
// the app that deletes learning data.

export type RestartDb = {
  chatSession: {
    findMany: (args: {
      where: { userId: string; courseSlug: string };
      select: { id: true };
    }) => Promise<Array<{ id: string }>>;
    deleteMany: (args: { where: { userId: string; courseSlug: string } }) => Promise<unknown>;
  };
  chatMessage: {
    deleteMany: (args: { where: { sessionId: { in: string[] } } }) => Promise<unknown>;
  };
  conceptProgress: {
    deleteMany: (args: { where: { userId: string; courseSlug: string } }) => Promise<unknown>;
  };
  debtItem: {
    deleteMany: (args: { where: { userId: string; courseSlug: string } }) => Promise<unknown>;
  };
  missionProgress: {
    deleteMany: (args: { where: { userId: string; courseSlug: string } }) => Promise<unknown>;
  };
  unitExamResult: {
    deleteMany: (args: { where: { userId: string; courseSlug: string } }) => Promise<unknown>;
  };
};

export async function restartCourse(db: RestartDb, userId: string, courseSlug: string): Promise<void> {
  const scope = { userId, courseSlug };
  const sessions = await db.chatSession.findMany({ where: scope, select: { id: true } });
  if (sessions.length > 0) {
    await db.chatMessage.deleteMany({ where: { sessionId: { in: sessions.map((s) => s.id) } } });
  }
  await db.chatSession.deleteMany({ where: scope });
  await db.conceptProgress.deleteMany({ where: scope });
  await db.debtItem.deleteMany({ where: scope });
  await db.missionProgress.deleteMany({ where: scope });
  await db.unitExamResult.deleteMany({ where: scope });
}
