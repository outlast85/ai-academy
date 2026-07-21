import { auth, currentUser } from "@clerk/nextjs/server";
import { Amatic_SC } from "next/font/google";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getOrCreateUser } from "@/lib/users";
import { getEnrolledSlugs } from "@/lib/enroll";
import { getCourse } from "@/lib/content/load";
import { resolveCurrentUnit } from "@/lib/progress";
import { getOrCreateSession, loadMessages } from "@/lib/chat-session";
import { needsRecap } from "@/lib/engine/recap";
import { ChatPanel } from "@/components/chat/ChatPanel";

// Design direction «הלוח» (owner pick 2026-07-22): the lesson lives on a
// green chalkboard in a wooden frame; chalk display face for titles.
const chalkTitle = Amatic_SC({ subsets: ["hebrew", "latin"], weight: "700" });

function Board({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-gradient-to-b from-[#9a6b43] to-[#7d5433] p-3 shadow-2xl shadow-black/50">
      <div className="rounded-md bg-[#2c4a3c] bg-[radial-gradient(ellipse_at_30%_20%,rgba(255,255,255,0.045),transparent_55%),radial-gradient(ellipse_at_75%_80%,rgba(255,255,255,0.03),transparent_50%)] px-6 py-6 text-[#f2efe6] sm:px-9">
        {children}
      </div>
      {/* chalk tray */}
      <div className="relative mx-8 mt-1.5 h-2 rounded-b bg-[#7d5433]">
        <span className="absolute -top-1.5 right-14 h-1.5 w-11 -rotate-1 rounded-full bg-[#f2efe6]" />
        <span className="absolute -top-1.5 right-32 h-1.5 w-9 rotate-2 rounded-full bg-[#f7d774]" />
      </div>
    </div>
  );
}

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
      <Board>
        <div className="py-10 text-center">
          <h1 className={`${chalkTitle.className} text-5xl`}>סיימת את הקורס! 🎉</h1>
          <p className="mt-3 font-light text-[#cfd8cc]">{course.title.he} — כל היחידות הושלמו.</p>
        </div>
      </Board>
    );
  }

  const session = await getOrCreateSession(db, user.id, course.slug, resolved.unit.id);
  const messages = await loadMessages(db, session.id);
  const recapDue = messages.length > 0 && needsRecap(session.lastActiveAt, new Date());

  return (
    <Board>
      <header className="mb-5">
        <h1 className={`${chalkTitle.className} inline-block text-4xl`}>{course.title.he}</h1>
        <div className="mt-0.5 h-1 w-28 rounded-full bg-[#f7d774]/85" />
        <p className="mt-2 text-sm font-light text-[#cfd8cc]">
          יחידה {resolved.index + 1} מתוך {course.units.length} · {resolved.unit.title}
        </p>
      </header>
      <ChatPanel
        slug={course.slug}
        initialMessages={messages}
        autoStart={messages.length === 0 || recapDue}
      />
    </Board>
  );
}
