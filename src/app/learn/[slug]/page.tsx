import { auth, currentUser } from "@clerk/nextjs/server";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getOrCreateUser } from "@/lib/users";
import { getEnrolledSlugs } from "@/lib/enroll";
import { getCourse } from "@/lib/content/load";
import { resolveCurrentUnit } from "@/lib/progress";
import { getOrCreateSession, loadMessages } from "@/lib/chat-session";
import { needsRecap } from "@/lib/engine/recap";
import { ChatPanel } from "@/components/chat/ChatPanel";

export default async function LearnPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { userId: clerkId } = await auth();
  if (!clerkId) return null; // proxy redirects; safety net

  const clerkUser = await currentUser();
  const user = await getOrCreateUser(db, clerkId, clerkUser?.emailAddresses[0]?.emailAddress ?? "");

  const course = getCourse(slug);
  if (!course || course.status !== "live") notFound();
  if (!(await getEnrolledSlugs(db, user.id)).includes(course.slug)) redirect(`/courses/${slug}`);

  const resolved = await resolveCurrentUnit(db, user.id, course);
  if (resolved.kind === "course_done") {
    return (
      <div className="rounded-xl border border-zinc-800 p-8 text-center">
        <h1 className="text-2xl font-bold">סיימת את הקורס! 🎉</h1>
        <p className="mt-2 text-zinc-400">{course.title.he} — כל היחידות הושלמו.</p>
      </div>
    );
  }

  const session = await getOrCreateSession(db, user.id, course.slug, resolved.unit.id);
  const messages = await loadMessages(db, session.id);
  const recapDue = messages.length > 0 && needsRecap(session.lastActiveAt, new Date());

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-bold">{course.title.he}</h1>
        <p className="text-sm text-zinc-400">
          יחידה {resolved.index + 1} מתוך {course.units.length}: {resolved.unit.title}
        </p>
      </header>
      <ChatPanel
        slug={course.slug}
        initialMessages={messages}
        autoStart={messages.length === 0 || recapDue}
        needsBackground={user.background === null}
      />
    </div>
  );
}
