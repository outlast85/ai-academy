import { auth, currentUser } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getOrCreateUser } from "@/lib/users";
import { getEnrolledSlugs } from "@/lib/enroll";
import { getCourse } from "@/lib/content/load";
import { restartCourse } from "@/lib/restart";

const bodySchema = z.object({ slug: z.string().min(1) });

// Destructive by design: wipes the course's sessions + progress for THIS user
// only. The UI gates it behind an explicit confirmation.
export async function POST(req: Request) {
  const { userId: clerkId } = await auth();
  if (!clerkId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const clerkUser = await currentUser();
  const user = await getOrCreateUser(db, clerkId, clerkUser?.emailAddresses[0]?.emailAddress ?? "");

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: "bad_json" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "bad_body" }, { status: 400 });

  const course = getCourse(parsed.data.slug);
  if (!course || course.status !== "live") {
    return NextResponse.json({ error: "course_not_found" }, { status: 404 });
  }
  const enrolled = (await getEnrolledSlugs(db, user.id)).includes(course.slug);
  if (!enrolled) return NextResponse.json({ error: "not_enrolled" }, { status: 403 });

  await db.$transaction(async (tx) => {
    await restartCourse(tx, user.id, course.slug);
  });

  return NextResponse.json({ ok: true });
}
