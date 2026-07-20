import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { CourseCard } from "@/components/CourseCard";
import type { Course } from "@/lib/content/schema";

const base = {
  slug: "c1",
  title: { he: "קורס לדוגמה", en: "Sample" },
  shelf: "basics",
  description: "תיאור",
  estimatedHours: 7,
  units: [],
} as Omit<Course, "status">;

describe("CourseCard", () => {
  it("live course shows hours and links to the course page", () => {
    render(<CourseCard course={{ ...base, status: "live" } as Course} />);
    expect(screen.getByRole("link")).toHaveAttribute("href", "/courses/c1");
    expect(screen.getByText(/7 שעות/)).toBeInTheDocument();
  });

  it("coming_soon course shows the badge and no link", () => {
    render(<CourseCard course={{ ...base, status: "coming_soon" } as Course} />);
    expect(screen.getByText("בקרוב")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
