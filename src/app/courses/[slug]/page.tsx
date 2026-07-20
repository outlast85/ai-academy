import { notFound } from "next/navigation";
import { auth, currentUser } from "@clerk/nextjs/server";
import { getCourse } from "@/lib/content/load";
import { db } from "@/lib/db";
import { getOrCreateUser } from "@/lib/users";
import { getEnrolledSlugs } from "@/lib/enroll";
import { EnrollButton } from "@/components/EnrollButton";

export default async function CoursePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const course = getCourse(slug);
  if (!course || course.status !== "live") notFound();

  let enrolled = false;
  const { userId: clerkId } = await auth();
  if (clerkId) {
    const clerkUser = await currentUser();
    const user = await getOrCreateUser(db, clerkId, clerkUser?.emailAddresses[0]?.emailAddress ?? "");
    enrolled = (await getEnrolledSlugs(db, user.id)).includes(slug);
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold">{course.title.he}</h1>
        <p className="ltr text-sm text-zinc-500">{course.title.en}</p>
        <p className="mt-3 max-w-2xl text-zinc-300">{course.description}</p>
        <p className="mt-2 text-sm text-zinc-400">זמן משוער: ~{course.estimatedHours} שעות</p>
        <div className="mt-5">
          <EnrollButton slug={course.slug} enrolled={enrolled} />
        </div>
      </div>

      <section>
        <h2 className="mb-4 text-xl font-semibold">תוכנית הלימודים</h2>
        <ol className="space-y-3">
          {course.units.map((unit, i) => (
            <li key={unit.id} className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-4">
              <div className="flex items-center justify-between">
                <h3 className="font-medium">יחידה {i + 1}: {unit.title}</h3>
                <span className="text-xs text-zinc-500">~{unit.estimatedMinutes} דקות · {unit.concepts.length} מושגים</span>
              </div>
              <p className="mt-1 text-sm text-zinc-400">{unit.goal}</p>
              <span className="mt-2 inline-block text-xs text-zinc-500">הלמידה עם המורה — בקרוב</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
