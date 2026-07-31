import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { loadCourses } from "@/lib/content/load";

describe("real course files", () => {
  it("all validate; the 5 built courses are live, demand meters stay coming_soon", () => {
    const courses = loadCourses(); // default dir = content/courses
    expect(courses.length).toBe(11);
    const live = courses.filter((c) => c.status === "live");
    expect(live.map((c) => c.slug).sort()).toEqual([
      "ai-basics",
      "build-ai-agents",
      "ncp-aai-prep",
      "python-for-ai",
      "reliable-ai",
    ]);
    const agents = live.find((c) => c.slug === "build-ai-agents")!;
    expect(agents.units.map((u) => u.concepts.length)).toEqual([8, 5, 5, 6]);
    expect(agents.units.map((u) => u.id)).toEqual([
      "what-is-an-agent",
      "loops-that-work",
      "from-loop-to-system",
      "build-your-agent",
    ]);
    // Demand-meter cards (spec §10) have no units and must never be live.
    for (const c of courses.filter((c) => c.units.length === 0)) {
      expect(c.status).toBe("coming_soon");
    }
  });

  it("pilot missions exist on the intended concepts (spec 2026-07-29)", () => {
    const courses = loadCourses();
    const concepts = courses.flatMap((c) => c.units.flatMap((u) => u.concepts));
    const withMission = concepts.filter((c) => c.mission).map((c) => c.id);
    expect(withMission.sort()).toEqual([
      "agent-design-capstone",
      "ai-in-your-life-capstone",
      "colab-basics",
      "deterministic-vs-generated",
      "first-run-and-verify",
      "handling-bad-output",
      "reliability-capstone",
      "retry-with-feedback",
      "script-capstone",
      "what-is-a-prompt",
    ]);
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

  it("every media entry (diagram/video) points at a real file under public/", () => {
    const concepts = loadCourses().flatMap((c) => c.units.flatMap((u) => u.concepts));
    const withMedia = concepts.filter((c) => c.media);
    expect(withMedia.length).toBeGreaterThanOrEqual(4); // 3 diagrams + the agent-loop lesson video
    for (const c of withMedia) {
      expect(existsSync(join(process.cwd(), "public", c.media!.src)), c.id).toBe(true);
    }
  });
});
