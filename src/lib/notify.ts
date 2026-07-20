import type { Course } from "./content/schema";

export type NotifyDb = {
  notifyRequest: {
    upsert: (args: {
      where: { userId_courseSlug: { userId: string; courseSlug: string } };
      update: Record<string, never>;
      create: { userId: string; courseSlug: string };
    }) => Promise<unknown>;
  };
};

export async function requestNotify(
  db: NotifyDb,
  userId: string,
  course: Course | undefined,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!course) return { ok: false, error: "course_not_found" };
  if (course.status === "live") return { ok: false, error: "course_is_live" };
  await db.notifyRequest.upsert({
    where: { userId_courseSlug: { userId, courseSlug: course.slug } },
    update: {},
    create: { userId, courseSlug: course.slug },
  });
  return { ok: true };
}
