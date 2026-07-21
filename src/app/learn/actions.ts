"use server";

import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";

export async function saveBackground(background: string): Promise<void> {
  const { userId: clerkId } = await auth();
  if (!clerkId) return;
  const trimmed = background.trim().slice(0, 200);
  if (!trimmed) return;
  await db.user.update({ where: { clerkId }, data: { background: trimmed } });
}
