import { describe, it, expect, vi } from "vitest";
import { requestNotify } from "@/lib/notify";
import type { Course } from "@/lib/content/schema";

const soonCourse = { slug: "soon-c", status: "coming_soon" } as Course;
const liveCourse = { slug: "live-c", status: "live" } as Course;

function fakeDb() {
  return { notifyRequest: { upsert: vi.fn().mockResolvedValue({ id: "n_1" }) } };
}

describe("requestNotify", () => {
  it("records interest in a coming_soon course (idempotent)", async () => {
    const db = fakeDb();
    const res = await requestNotify(db, "u_1", soonCourse);
    expect(res).toEqual({ ok: true });
    expect(db.notifyRequest.upsert).toHaveBeenCalledWith({
      where: { userId_courseSlug: { userId: "u_1", courseSlug: "soon-c" } },
      update: {},
      create: { userId: "u_1", courseSlug: "soon-c" },
    });
  });

  it("rejects live courses (enroll instead)", async () => {
    expect(await requestNotify(fakeDb(), "u_1", liveCourse)).toEqual({
      ok: false,
      error: "course_is_live",
    });
  });

  it("rejects unknown courses", async () => {
    expect(await requestNotify(fakeDb(), "u_1", undefined)).toEqual({
      ok: false,
      error: "course_not_found",
    });
  });
});
