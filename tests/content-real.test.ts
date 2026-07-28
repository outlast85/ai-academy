import { describe, it, expect } from "vitest";
import { loadCourses } from "@/lib/content/load";

describe("real course files", () => {
  it("all validate, exactly one is live in phase 1", () => {
    const courses = loadCourses(); // default dir = content/courses
    expect(courses.length).toBe(7);
    const live = courses.filter((c) => c.status === "live");
    expect(live.map((c) => c.slug)).toEqual(["build-ai-agents"]);
    expect(live[0].units.length).toBe(2);
    expect(live[0].units.map((u) => u.concepts.length)).toEqual([8, 5]);
    expect(live[0].units[1].id).toBe("loops-that-work");
  });
});
