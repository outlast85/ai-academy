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
  Amatic_SC: () => ({ className: "font-amatic" }),
}));

// jsdom doesn't implement scrollIntoView; ChatPanel's auto-scroll-to-bottom
// effect calls it on every message, so tests need a no-op stub.
if (!window.HTMLElement.prototype.scrollIntoView) {
  window.HTMLElement.prototype.scrollIntoView = () => {};
}
