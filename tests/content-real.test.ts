import { describe, it, expect } from "vitest";
import { loadCourses } from "@/lib/content/load";

describe("real course files", () => {
  it("all validate, exactly one is live in phase 1", () => {
    const courses = loadCourses(); // default dir = content/courses
    expect(courses.length).toBe(6);
    const live = courses.filter((c) => c.status === "live");
    expect(live.map((c) => c.slug)).toEqual(["build-ai-agents"]);
    expect(live[0].units.length).toBeGreaterThan(0);
  });
});
