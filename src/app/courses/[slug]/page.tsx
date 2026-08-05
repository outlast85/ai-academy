import Link from "next/link";
import { notFound } from "next/navigation";
import { SignInButton } from "@clerk/nextjs";
import { auth, currentUser } from "@clerk/nextjs/server";
import { chalkTitle } from "@/lib/fonts";
import { getCourse } from "@/lib/content/load";
import { db } from "@/lib/db";
import { getOrCreateUser } from "@/lib/users";
import { getEnrolledSlugs } from "@/lib/enroll";
import { videoUrl } from "@/lib/videoUrl";
import { EnrollButton } from "@/components/EnrollButton";

export default async function CoursePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const course = getCourse(slug);
  if (!course || course.status !== "live") notFound();

  let enrolled = false;
  const { userId: clerkId } = await auth();
  const signedIn = Boolean(clerkId);
  if (clerkId) {
    const clerkUser = await currentUser();
    const user = await getOrCreateUser(db, clerkId, clerkUser?.emailAddresses[0]?.emailAddress ?? "");
    enrolled = (await getEnrolledSlugs(db, user.id)).includes(slug);
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className={`${chalkTitle.className} text-5xl`}>{course.title.he}</h1>
        <div className="mt-1 h-1 w-24 rounded-full bg-chalk-yellow/85" />
        <p className="ltr mt-2 text-sm text-chalk-dim/70">{course.title.en}</p>
        <p className="mt-3 max-w-2xl font-light text-chalk-dim">{course.description}</p>
        <p className="mt-2 text-sm text-chalk-dim/80">זמן משוער: ~{course.estimatedHours} שעות</p>
        <div className="mt-5 flex items-center gap-3">
          {enrolled && (
            <Link
              href={`/learn/${course.slug}`}
              className="rounded bg-chalk-yellow px-4 py-2 font-bold text-board-deep"
            >
              המשך ללמוד
            </Link>
          )}
          {signedIn ? (
            <EnrollButton slug={course.slug} enrolled={enrolled} />
          ) : (
            <SignInButton mode="modal">
              <button className="rounded bg-chalk-yellow px-4 py-2 font-bold text-board-deep">
                התחברו כדי להתחיל ללמוד
              </button>
            </SignInButton>
          )}
        </div>
      </div>

      {course.introVideo && (
        <section>
          <h2 className="mb-4 inline-block border-b-2 border-chalk-yellow/80 pb-1 text-xl font-semibold text-chalk">סרטון פתיחה</h2>
          {/* chalk frame like the inline diagrams; plain <video> keeps it dependency-free */}
          <video
            controls
            preload="metadata"
            src={videoUrl(course.introVideo)}
            className="w-full max-w-2xl rounded-sm border-2 border-chalk-dim/40 bg-black shadow-md shadow-black/30"
          />
        </section>
      )}

      <section>
        <h2 className="mb-4 inline-block border-b-2 border-chalk-yellow/80 pb-1 text-xl font-semibold text-chalk">תוכנית הלימודים</h2>
        <ol className="space-y-3">
          {course.units.map((unit, i) => (
            // syllabus units = lined paper pages pinned under the title
            <li key={unit.id} className="rounded-sm bg-note p-4 text-note-ink shadow-md shadow-black/30">
              <div className="flex items-center justify-between">
                <h3 className="font-medium">יחידה {i + 1}: {unit.title}</h3>
                <span className="text-xs text-note-ink/60">~{unit.estimatedMinutes} דקות · {unit.concepts.length} שיעורים</span>
              </div>
              <p className="mt-1 text-sm text-note-ink/80">{unit.goal}</p>
              <ol className="mt-3 space-y-1 border-t border-note-ink/15 pt-2">
                {unit.concepts.map((concept, j) => (
                  <li key={concept.id} className="text-sm text-note-ink/75">
                    <span className="text-note-ink/50">{i + 1}.{j + 1}</span> {concept.title}
                    {concept.mission && <span className="mr-1 text-xs text-note-ink/60"> · 🛠 משימה</span>}
                    {concept.media?.type === "video" && <span className="mr-1 text-xs text-note-ink/60"> · 🎬</span>}
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
