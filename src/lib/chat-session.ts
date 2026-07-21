import type { SessionState } from "./engine/state";

export type ChatSessionRow = { id: string; state: unknown; lastActiveAt: Date; createdAt: Date };

export type SessionDb = {
  chatSession: {
    upsert: (args: {
      where: { userId_courseSlug_unitId: { userId: string; courseSlug: string; unitId: string } };
      update: Record<string, never>;
      create: { userId: string; courseSlug: string; unitId: string };
    }) => Promise<ChatSessionRow>;
  };
  chatMessage: {
    findMany: (args: {
      where: { sessionId: string };
      orderBy: { createdAt: "asc" };
      select: { role: true; content: true };
    }) => Promise<Array<{ role: string; content: string }>>;
    findFirst: (args: { where: { sessionId: string } }) => Promise<unknown | null>;
  };
};

export async function getOrCreateSession(
  db: SessionDb,
  userId: string,
  courseSlug: string,
  unitId: string,
): Promise<ChatSessionRow> {
  return db.chatSession.upsert({
    where: { userId_courseSlug_unitId: { userId, courseSlug, unitId } },
    update: {},
    create: { userId, courseSlug, unitId },
  });
}

export async function hasMessages(db: SessionDb, sessionId: string): Promise<boolean> {
  return (await db.chatMessage.findFirst({ where: { sessionId } })) !== null;
}

export async function loadMessages(
  db: SessionDb,
  sessionId: string,
): Promise<Array<{ role: string; content: string }>> {
  return db.chatMessage.findMany({
    where: { sessionId },
    orderBy: { createdAt: "asc" },
    select: { role: true, content: true },
  });
}

export type SessionWriteDb = {
  chatMessage: {
    createMany: (args: {
      data: Array<{ sessionId: string; role: string; content: string; createdAt: Date }>;
    }) => Promise<unknown>;
  };
  chatSession: {
    update: (args: {
      where: { id: string };
      data: { state: SessionState; lastActiveAt: Date };
    }) => Promise<unknown>;
  };
};

/** The only writer of chat history. Engine role "assistant" maps to DB role
 * "tutor" upstream (replies arrive already tutor-authored). Explicit +1ms
 * createdAt offsets keep a turn's rows in display order — createMany rows
 * otherwise share one timestamp and interleave on read. */
export async function persistTurn(
  db: SessionWriteDb,
  sessionId: string,
  userMessage: string | null,
  replies: string[],
  state: SessionState,
  now: Date,
): Promise<void> {
  const texts = [
    ...(userMessage === null ? [] : [{ role: "user", content: userMessage }]),
    ...replies.map((content) => ({ role: "tutor", content })),
  ];
  if (texts.length > 0) {
    await db.chatMessage.createMany({
      data: texts.map((t, i) => ({ sessionId, ...t, createdAt: new Date(now.getTime() + i) })),
    });
  }
  await db.chatSession.update({ where: { id: sessionId }, data: { state, lastActiveAt: now } });
}
