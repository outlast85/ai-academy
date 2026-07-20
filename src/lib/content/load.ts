import fs from "node:fs";
import path from "node:path";
import { courseSchema, type Course, type Shelf } from "./schema";

const DEFAULT_DIR = path.join(process.cwd(), "content", "courses");

export const SHELF_LABELS: Record<Shelf, string> = {
  basics: "יסודות",
  applied: "AI מעשי",
  cert: "הכנה להסמכות",
};

export function loadCourses(dir: string = DEFAULT_DIR): Course[] {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json"));
  const courses = files.map((file) => {
    const raw = fs.readFileSync(path.join(dir, file), "utf-8");
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch (e) {
      throw new Error(`Invalid course file ${file}: ${(e as Error).message}`);
    }
    const parsed = courseSchema.safeParse(json);
    if (!parsed.success) {
      throw new Error(`Invalid course file ${file}: ${parsed.error.message}`);
    }
    return parsed.data;
  });
  return courses.sort((a, b) => {
    if (a.status !== b.status) return a.status === "live" ? -1 : 1;
    return a.title.he.localeCompare(b.title.he, "he");
  });
}

export function getCourse(slug: string, dir: string = DEFAULT_DIR): Course | undefined {
  return loadCourses(dir).find((c) => c.slug === slug);
}

export function groupByShelf(courses: Course[]): Record<Shelf, Course[]> {
  const grouped: Record<Shelf, Course[]> = { basics: [], applied: [], cert: [] };
  for (const course of courses) grouped[course.shelf].push(course);
  return grouped;
}
