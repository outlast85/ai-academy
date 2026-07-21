import { Amatic_SC } from "next/font/google";

// The chalk display face of the «הלוח» design direction — used for titles
// everywhere (site header, page headings, board titles). Body text stays
// Heebo (loaded in the root layout).
export const chalkTitle = Amatic_SC({ subsets: ["hebrew", "latin"], weight: "700" });
