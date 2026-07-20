import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

describe("RootLayout", () => {
  it("declares Hebrew RTL document", () => {
    const src = fs.readFileSync(path.join(process.cwd(), "src/app/layout.tsx"), "utf-8");
    expect(src).toContain('lang="he"');
    expect(src).toContain('dir="rtl"');
  });
});
