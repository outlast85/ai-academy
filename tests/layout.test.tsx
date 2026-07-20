import { describe, it, expect } from "vitest";
import RootLayout from "@/app/layout";

describe("RootLayout", () => {
  it("declares Hebrew RTL document", () => {
    const el = RootLayout({ children: <p>שלום</p> }) as React.ReactElement<{
      lang: string; dir: string;
    }>;
    expect(el.props.lang).toBe("he");
    expect(el.props.dir).toBe("rtl");
  });
});
