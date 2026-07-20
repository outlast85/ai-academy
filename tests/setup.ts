import "@testing-library/jest-dom/vitest";
import { afterEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";

// vitest runs without `globals: true`, so RTL's auto-cleanup never registers;
// without this, DOM from one test leaks into the next.
afterEach(cleanup);

// next/font/google is a compiler transform; its runtime module is empty,
// so tests need a stub that mimics the font loader's return shape.
vi.mock("next/font/google", () => ({
  Heebo: () => ({ className: "font-heebo" }),
}));
