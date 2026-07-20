import type { Course } from "./content/schema";

export type EnrollDb = {
  enrollment: {
    upsert: (args: {
      where: { userId_courseSlug: { userId: string; courseSlug: string } };
      update: Record<string, never>;
      create: { userId: string; courseSlug: string };
    }) => Promise<unknown>;
    findMany: (args: {
      where: { userId: string };
    }) => Promise<Array<{ courseSlug: string }>>;
  };
};

export type EnrollResult = { ok: true } | { ok: false; error: string };

export function parseSlugBody(raw: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      typeof (parsed as { slug?: unknown }).slug === "string"
    ) {
      return (parsed as { slug: string }).slug;
    }
  } catch {
    // malformed JSON → undefined
  }
  return undefined;
}

export async function enrollUser(
  db: EnrollDb,
  userId: string,
  course: Course | undefined,
): Promise<EnrollResult> {
  if (!course) return { ok: false, error: "course_not_found" };
  if (course.status !== "live") return { ok: false, error: "course_not_live" };
  await db.enrollment.upsert({
    where: { userId_courseSlug: { userId, courseSlug: course.slug } },
    update: {},
    create: { userId, courseSlug: course.slug },
  });
  return { ok: true };
}

export async function getEnrolledSlugs(db: EnrollDb, userId: string): Promise<string[]> {
  const rows = await db.enrollment.findMany({ where: { userId } });
  return rows.map((r) => r.courseSlug);
}
