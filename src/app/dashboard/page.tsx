import Link from "next/link";
import { auth, currentUser } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { getOrCreateUser } from "@/lib/users";
import { getEnrolledSlugs } from "@/lib/enroll";
import { getCourse } from "@/lib/content/load";

export default async function DashboardPage() {
  const { userId: clerkId } = await auth();
  if (!clerkId) return null; // middleware redirects; safety net

  const clerkUser = await currentUser();
  const user = await getOrCreateUser(db, clerkId, clerkUser?.emailAddresses[0]?.emailAddress ?? "");
  const slugs = await getEnrolledSlugs(db, user.id);
  const courses = slugs.map((s) => getCourse(s)).filter((c) => c !== undefined);

  return (
    <div className="space-y-8">
      <h1 className="text-3xl font-bold">האזור שלי</h1>
      {courses.length === 0 ? (
        <div className="rounded-xl border border-zinc-800 p-8 text-center">
          <p className="text-zinc-300">עדיין לא נרשמתם לאף קורס.</p>
          <Link href="/catalog" className="mt-3 inline-block rounded-lg bg-white px-4 py-2 font-medium text-zinc-900">
            לקטלוג הקורסים
          </Link>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {courses.map((course) => (
            <Link key={course.slug} href={`/courses/${course.slug}`}
              className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5 hover:border-zinc-600">
              <h3 className="font-semibold">{course.title.he}</h3>
              <p className="mt-1 text-sm text-zinc-400">ההתקדמות תופיע כאן כשנפתח את הלמידה</p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
