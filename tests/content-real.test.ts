import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { loadCourses } from "@/lib/content/load";

describe("real course files", () => {
  it("all validate; the 5 built courses are live, demand meters stay coming_soon", () => {
    const courses = loadCourses(); // default dir = content/courses
    expect(courses.length).toBe(16);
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
      "exam-strategy-and-drills", // claude-architect-prep (built 2026-08-14, coming_soon until vids)
      "first-run-and-verify",
      "handling-bad-output",
      "headless-and-cicd", // claude-architect-prep
      "mcp-in-practice", // claude-architect-prep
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

  // Videos live in Vercel Blob (uploaded by the wiring flow), not in the repo.
  // The manifest is appended at upload time — membership here is the typo guard.
  const blobManifest = new Set(
    readFileSync(
      join(process.cwd(), "docs/superpowers/video-pipeline/blob-manifest.txt"),
      "utf8",
    )
      .split("\n")
      .filter(Boolean),
  );

  it("intro videos are uploaded to Blob (all 5 live courses have one)", () => {
    const courses = loadCourses();
    expect(courses.find((c) => c.slug === "build-ai-agents")?.introVideo).toBe(
      "/videos/build-ai-agents-intro.mp4",
    );
    const withIntro = courses.filter((c) => c.introVideo);
    expect(withIntro.length).toBeGreaterThanOrEqual(5);
    for (const c of withIntro) {
      expect(blobManifest.has(c.introVideo!), c.slug).toBe(true);
    }
  });

  it("every media entry points at a real diagram under public/ or an uploaded Blob video", () => {
    const concepts = loadCourses().flatMap((c) => c.units.flatMap((u) => u.concepts));
    const withMedia = concepts.filter((c) => c.media);
    expect(withMedia.length).toBeGreaterThanOrEqual(4);
    for (const c of withMedia) {
      if (c.media!.type === "video") {
        expect(blobManifest.has(c.media!.src), c.id).toBe(true);
      } else {
        expect(existsSync(join(process.cwd(), "public", c.media!.src)), c.id).toBe(true);
      }
    }
  });
});
