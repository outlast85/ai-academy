import Link from "next/link";
import { auth, currentUser } from "@clerk/nextjs/server";
import { chalkTitle } from "@/lib/fonts";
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
      <h1 className={`${chalkTitle.className} text-5xl`}>האזור שלי</h1>
      {courses.length === 0 ? (
        <div className="rounded-lg bg-gradient-to-b from-wood to-wood-dark p-1.5 shadow-lg shadow-black/40">
          <div className="rounded bg-board p-8 text-center">
            <p className="font-light text-chalk-dim">עדיין לא נרשמתם לאף קורס.</p>
            <Link href="/catalog" className="mt-3 inline-block rounded bg-chalk-yellow px-4 py-2 font-bold text-board-deep">
              לקטלוג הקורסים
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {courses.map((course) => (
            <div key={course.slug} className="rounded-lg bg-gradient-to-b from-wood to-wood-dark p-1.5 shadow-lg shadow-black/40">
              <div className="rounded bg-board p-5">
                <h3 className="font-semibold text-chalk">{course.title.he}</h3>
                <div className="mt-3 flex gap-3">
                  <Link
                    href={`/learn/${course.slug}`}
                    className="rounded bg-chalk-yellow px-4 py-2 text-sm font-bold text-board-deep"
                  >
                    המשך ללמוד
                  </Link>
                  <Link
                    href={`/courses/${course.slug}`}
                    className="rounded border border-chalk-dim/40 px-4 py-2 text-sm text-chalk-dim hover:text-chalk"
                  >
                    פרטי הקורס
                  </Link>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
