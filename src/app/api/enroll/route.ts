import { NextResponse } from "next/server";
import { auth, currentUser } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { getOrCreateUser } from "@/lib/users";
import { enrollUser, parseSlugBody } from "@/lib/enroll";
import { getCourse } from "@/lib/content/load";

export async function POST(req: Request) {
  const { userId: clerkId } = await auth();
  if (!clerkId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const clerkUser = await currentUser();
  const email = clerkUser?.emailAddresses[0]?.emailAddress ?? "";
  const user = await getOrCreateUser(db, clerkId, email);

  const raw = await req.text();
  const slug = parseSlugBody(raw);
  const result = await enrollUser(db, user.id, slug ? getCourse(slug) : undefined);

  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ ok: true });
}
