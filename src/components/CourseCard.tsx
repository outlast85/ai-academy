import Link from "next/link";
import type { Course } from "@/lib/content/schema";
import { NotifyButton } from "./NotifyButton";

export function CourseCard({ course }: { course: Course }) {
  const body = (
    <div className="flex h-full flex-col rounded-xl border border-zinc-800 bg-zinc-900/60 p-5 transition hover:border-zinc-600">
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-lg font-semibold">{course.title.he}</h3>
        {course.status === "coming_soon" && (
          <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-xs text-zinc-400">בקרוב</span>
        )}
      </div>
      <p className="ltr text-xs text-zinc-500">{course.title.en}</p>
      <p className="mt-2 flex-1 text-sm text-zinc-300">{course.description}</p>
      <div className="mt-4 flex items-center justify-between">
        <span className="text-xs text-zinc-400">~{course.estimatedHours} שעות</span>
        {course.status === "coming_soon" && <NotifyButton slug={course.slug} />}
      </div>
    </div>
  );

  if (course.status === "live") {
    return <Link href={`/courses/${course.slug}`}>{body}</Link>;
  }
  return body;
}
