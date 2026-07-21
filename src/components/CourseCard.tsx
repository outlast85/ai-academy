import Link from "next/link";
import type { Course } from "@/lib/content/schema";
import { NotifyButton } from "./NotifyButton";

export function CourseCard({ course }: { course: Course }) {
  const body = (
    // each course = a small framed chalkboard on the classroom wall
    <div className="h-full rounded-lg bg-gradient-to-b from-wood to-wood-dark p-1.5 shadow-lg shadow-black/40 transition hover:-translate-y-0.5 hover:shadow-xl">
      <div className="flex h-full flex-col rounded bg-board p-5">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-lg font-semibold text-chalk">{course.title.he}</h3>
          {course.status === "coming_soon" && (
            <span className="-rotate-2 rounded-sm bg-note px-2 py-0.5 text-xs font-medium text-note-ink shadow">בקרוב</span>
          )}
        </div>
        <p className="ltr text-xs text-chalk-dim/70">{course.title.en}</p>
        <p className="mt-2 flex-1 text-sm font-light text-chalk-dim">{course.description}</p>
        <div className="mt-4 flex items-center justify-between">
          <span className="text-xs text-chalk-yellow">~{course.estimatedHours} שעות</span>
          {course.status === "coming_soon" && <NotifyButton slug={course.slug} />}
        </div>
      </div>
    </div>
  );

  if (course.status === "live") {
    return <Link href={`/courses/${course.slug}`}>{body}</Link>;
  }
  return body;
}
