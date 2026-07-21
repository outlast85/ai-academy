export type UserDb = {
  user: {
    upsert: (args: {
      where: { clerkId: string };
      update: { email: string };
      create: { clerkId: string; email: string };
    }) => Promise<{ id: string; background: string | null }>;
  };
};

export async function getOrCreateUser(
  db: UserDb,
  clerkId: string,
  email: string,
): Promise<{ id: string; background: string | null }> {
  return db.user.upsert({
    where: { clerkId },
    update: { email },
    create: { clerkId, email },
  });
}
