import "@testing-library/jest-dom/vitest";
import { vi } from "vitest";

// next/font/google is a compiler transform; its runtime module is empty,
// so tests need a stub that mimics the font loader's return shape.
vi.mock("next/font/google", () => ({
  Heebo: () => ({ className: "font-heebo" }),
}));
