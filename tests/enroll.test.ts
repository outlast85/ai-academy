import { describe, it, expect, vi } from "vitest";
import { enrollUser, getEnrolledSlugs, parseSlugBody } from "@/lib/enroll";
import type { Course } from "@/lib/content/schema";

const liveCourse = { slug: "live-c", status: "live" } as Course;
const soonCourse = { slug: "soon-c", status: "coming_soon" } as Course;

function fakeDb() {
  return {
    enrollment: {
      upsert: vi.fn().mockResolvedValue({ id: "e_1" }),
      findMany: vi.fn().mockResolvedValue([{ courseSlug: "live-c" }]),
    },
  };
}

describe("enrollUser", () => {
  it("enrolls a user in a live course (idempotent upsert)", async () => {
    const db = fakeDb();
    const res = await enrollUser(db, "u_1", liveCourse);
    expect(res).toEqual({ ok: true });
    expect(db.enrollment.upsert).toHaveBeenCalledWith({
      where: { userId_courseSlug: { userId: "u_1", courseSlug: "live-c" } },
      update: {},
      create: { userId: "u_1", courseSlug: "live-c" },
    });
  });

  it("rejects a coming_soon course", async () => {
    const res = await enrollUser(fakeDb(), "u_1", soonCourse);
    expect(res).toEqual({ ok: false, error: "course_not_live" });
  });

  it("rejects an unknown course", async () => {
    const res = await enrollUser(fakeDb(), "u_1", undefined);
    expect(res).toEqual({ ok: false, error: "course_not_found" });
  });
});

describe("parseSlugBody", () => {
  it("returns the slug for valid JSON with a string slug", () => {
    expect(parseSlugBody('{"slug":"x"}')).toBe("x");
  });

  it("returns undefined for malformed JSON or a non-string slug", () => {
    expect(parseSlugBody("not json")).toBeUndefined();
    expect(parseSlugBody('{"slug":42}')).toBeUndefined();
  });
});

describe("getEnrolledSlugs", () => {
  it("returns the user's course slugs", async () => {
    expect(await getEnrolledSlugs(fakeDb(), "u_1")).toEqual(["live-c"]);
  });
});
