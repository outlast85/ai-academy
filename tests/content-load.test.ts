import { describe, it, expect } from "vitest";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { loadCourses, getCourse, groupByShelf, SHELF_LABELS } from "@/lib/content/load";

const FIXTURES = path.join(__dirname, "fixtures", "courses");

function dirWithOnly(file: string): string {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "courses-"));
  fs.copyFileSync(path.join(FIXTURES, file), path.join(tmp, file));
  return tmp;
}

describe("content loader", () => {
  it("loads and validates good courses", () => {
    const courses = loadCourses(dirWithOnly("good.json"));
    expect(courses).toHaveLength(1);
    expect(courses[0].slug).toBe("good-course");
  });

  it("throws with the filename for invalid course files", () => {
    expect(() => loadCourses(dirWithOnly("bad.json"))).toThrow(/bad\.json/);
  });

  it("throws with the filename for malformed JSON files", () => {
    expect(() => loadCourses(dirWithOnly("malformed.json"))).toThrow(/malformed\.json/);
  });

  it("getCourse finds by slug and returns undefined otherwise", () => {
    const dir = dirWithOnly("good.json");
    expect(getCourse("good-course", dir)?.title.en).toBe("Good Course");
    expect(getCourse("nope", dir)).toBeUndefined();
  });

  it("groupByShelf buckets courses and SHELF_LABELS covers all shelves", () => {
    const courses = loadCourses(dirWithOnly("good.json"));
    const grouped = groupByShelf(courses);
    expect(grouped.basics).toHaveLength(1);
    expect(grouped.applied).toEqual([]);
    expect(grouped.cert).toEqual([]);
    for (const shelf of ["basics", "applied", "cert"] as const) {
      expect(SHELF_LABELS[shelf].length).toBeGreaterThan(0);
    }
  });
});
