import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { loadCourses } from "@/lib/content/load";

describe("real course files", () => {
  it("all validate, exactly one is live in phase 1", () => {
    const courses = loadCourses(); // default dir = content/courses
    expect(courses.length).toBe(8);
    const live = courses.filter((c) => c.status === "live");
    expect(live.map((c) => c.slug)).toEqual(["build-ai-agents"]);
    expect(live[0].units.length).toBe(2);
    expect(live[0].units.map((u) => u.concepts.length)).toEqual([8, 5]);
    expect(live[0].units[1].id).toBe("loops-that-work");
  });

  it("pilot missions exist on the intended concepts (spec 2026-07-29)", () => {
    const courses = loadCourses();
    const concepts = courses.flatMap((c) => c.units.flatMap((u) => u.concepts));
    const withMission = concepts.filter((c) => c.mission).map((c) => c.id);
    expect(withMission.sort()).toEqual(["deterministic-vs-generated", "retry-with-feedback", "what-is-a-prompt"]);
    // Every mission teaches the fenced-evidence format — the engine's
    // deterministic evidence detection depends on it.
    for (const c of concepts.filter((c) => c.mission)) {
      expect(c.mission!.evidencePrompt).toContain("```");
    }
  });

  it("intro videos point at real files under public/ (agents has one)", () => {
    const courses = loadCourses();
    expect(courses.find((c) => c.slug === "build-ai-agents")?.introVideo).toBe(
      "/videos/build-ai-agents-intro.mp4",
    );
    for (const c of courses.filter((c) => c.introVideo)) {
      expect(existsSync(join(process.cwd(), "public", c.introVideo!))).toBe(true);
    }
  });
});
