# AI Academy Phase 1 — Platform Skeleton Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A deployable Hebrew-RTL Next.js app with a course catalog loaded from validated JSON files, Clerk auth, enrollment, notify-me demand capture, and a student dashboard — everything the Phase 2 tutor loop plugs into.

**Architecture:** Standard containerizable Next.js App Router app. Course content lives in `content/courses/*.json`, validated by a zod schema and loaded server-side at build/request time (no CMS, no DB for content). Postgres (Neon free tier) via Prisma stores only user-generated state (users, enrollments, notify requests). All DB-touching logic lives in small `src/lib/*` functions that take the db client as a parameter — API routes are thin glue, tests inject a fake client (no DB needed in CI).

**Tech Stack:** Next.js (App Router, TypeScript strict), Tailwind CSS 4, Clerk (`@clerk/nextjs` + `@clerk/localizations` heIL), Prisma + Neon Postgres, zod, Vitest + @testing-library/react (jsdom).

## Global Constraints

- UI is Hebrew, RTL: `<html lang="he" dir="rtl">`; code/English terms render LTR inline (`unicode-bidi: isolate`).
- **No Vercel-only services** (no Vercel Blob/KV). App must run in any Node container.
- **No billing code** anywhere in v1. `Subscription` model is NOT created in Phase 1 (YAGNI — added when billing phase starts).
- **No fixed-cost services**: Neon free tier, Clerk free tier, nothing else.
- **Never reuse another project's `DATABASE_URL`.** This app gets its own new free Neon project.
- No AI/model calls in Phase 1.
- Course content only from `content/courses/*.json`, validated by the schema in Task 3. Invalid content must fail the build/tests, not render.
- In Phase 1 seed data, only `build-ai-agents` is `live`; the other courses are `coming_soon` until their content lands (spec build-order steps 3-4).
- Tests: Vitest, run with `npm test`. Every lib function is covered; components get render tests where cheap.
- Commit after every task (conventional commits, English).

---

### Task 1: Scaffold app + test tooling

**Files:**
- Create: entire app via `create-next-app` in the existing repo root `~/Desktop/ai-academy/`
- Create: `vitest.config.ts`, `tests/setup.ts`, `tests/smoke.test.ts`
- Modify: `package.json` (test scripts)

**Interfaces:**
- Produces: working `npm run dev`, `npm test`, `@/` path alias to `src/`.

- [ ] **Step 1: Scaffold Next.js into the repo**

```bash
cd ~/Desktop/ai-academy
npx create-next-app@latest . --typescript --tailwind --eslint --app --src-dir --import-alias "@/*" --no-turbopack
```

(`.` is safe: the repo contains only `docs/` and `.git`; create-next-app will keep them. If it complains about a non-empty directory, run it in a temp dir and move the generated files in, preserving `docs/`.)

- [ ] **Step 2: Install test + runtime deps**

```bash
npm i zod @clerk/nextjs @clerk/localizations @prisma/client
npm i -D vitest @vitejs/plugin-react jsdom @testing-library/react @testing-library/jest-dom prisma
```

- [ ] **Step 3: Vitest config**

`vitest.config.ts`:
```ts
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/**/*.test.{ts,tsx}"],
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") },
  },
});
```

`tests/setup.ts`:
```ts
import "@testing-library/jest-dom/vitest";
```

Add to `package.json` scripts:
```json
"test": "vitest run",
"test:watch": "vitest"
```

- [ ] **Step 4: Smoke test**

`tests/smoke.test.ts`:
```ts
import { describe, it, expect } from "vitest";

describe("toolchain", () => {
  it("runs tests", () => {
    expect(1 + 1).toBe(2);
  });
});
```

- [ ] **Step 5: Verify**

Run: `npm test` → Expected: 1 passed.
Run: `npm run build` → Expected: build succeeds.

- [ ] **Step 6: Commit**

```bash
git add -A ':!docs' && git add docs
git commit -m "chore: scaffold Next.js app with Vitest toolchain"
```

---

### Task 2: Hebrew RTL base layout

**Files:**
- Modify: `src/app/layout.tsx`, `src/app/globals.css`
- Test: `tests/layout.test.tsx`

**Interfaces:**
- Produces: root layout with `lang="he" dir="rtl"`, Heebo font, dark neutral theme, `<main>` wrapper. Clerk is added in Task 7 — Phase 1 keeps layout Clerk-free until then.

- [ ] **Step 1: Write the failing test**

`tests/layout.test.tsx`:
```tsx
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- layout` → Expected: FAIL (default layout has `lang="en"`, no `dir`).

- [ ] **Step 3: Implement layout**

`src/app/layout.tsx`:
```tsx
import type { Metadata } from "next";
import { Heebo } from "next/font/google";
import "./globals.css";

const heebo = Heebo({ subsets: ["hebrew", "latin"] });

export const metadata: Metadata = {
  title: "AI Academy — לומדים AI בעברית",
  description: "מורה AI פרטי שמלמד אתכם בינה מלאכותית, צעד אחר צעד, בעברית.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="he" dir="rtl">
      <body className={`${heebo.className} min-h-screen bg-zinc-950 text-zinc-100 antialiased`}>
        <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
      </body>
    </html>
  );
}
```

Append to `src/app/globals.css`:
```css
/* English technical terms & code render LTR inside RTL text */
code, pre, .ltr {
  direction: ltr;
  unicode-bidi: isolate;
}
```

- [ ] **Step 4: Run tests**

Run: `npm test` → Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/app/layout.tsx src/app/globals.css tests/layout.test.tsx
git commit -m "feat: Hebrew RTL root layout with Heebo font"
```

---

### Task 3: Course content schema

**Files:**
- Create: `src/lib/content/schema.ts`
- Test: `tests/content-schema.test.ts`

**Interfaces:**
- Produces: `courseSchema` (zod), types `Course`, `Unit`, `Concept`, `Mcq`, `Shelf` (`"basics" | "applied" | "cert"`), `CourseStatus` (`"live" | "coming_soon"`). Task 4's loader and all pages consume these.

- [ ] **Step 1: Write the failing tests**

`tests/content-schema.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { courseSchema } from "@/lib/content/schema";

const validCourse = {
  slug: "test-course",
  title: { he: "קורס בדיקה", en: "Test Course" },
  shelf: "applied",
  status: "live",
  description: "תיאור הקורס",
  estimatedHours: 10,
  units: [
    {
      id: "u1",
      title: "יחידה 1",
      goal: "אחרי היחידה הזו תדעו X",
      estimatedMinutes: 45,
      examPassThreshold: 0.8,
      concepts: [
        {
          id: "c1",
          title: "מושג ראשון",
          teachingNotes: "העובדות שמותר למורה ללמד.",
          mcqs: [
            { stem: "מה נכון?", options: ["א", "ב", "ג"], correctIndex: 1, why: "כי ככה." },
          ],
        },
      ],
    },
  ],
};

describe("courseSchema", () => {
  it("accepts a valid course", () => {
    expect(courseSchema.parse(validCourse).slug).toBe("test-course");
  });

  it("rejects a bad shelf", () => {
    expect(() => courseSchema.parse({ ...validCourse, shelf: "video" })).toThrow();
  });

  it("rejects an MCQ whose correctIndex is out of range", () => {
    const bad = structuredClone(validCourse);
    bad.units[0].concepts[0].mcqs[0].correctIndex = 9;
    expect(() => courseSchema.parse(bad)).toThrow();
  });

  it("allows a coming_soon course with no units", () => {
    const soon = { ...validCourse, slug: "soon", status: "coming_soon", units: [] };
    expect(courseSchema.parse(soon).units).toEqual([]);
  });

  it("defaults examPassThreshold to 0.8", () => {
    const c = structuredClone(validCourse);
    delete (c.units[0] as Record<string, unknown>).examPassThreshold;
    expect(courseSchema.parse(c).units[0].examPassThreshold).toBe(0.8);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm test -- content-schema` → Expected: FAIL (module not found).

- [ ] **Step 3: Implement schema**

`src/lib/content/schema.ts`:
```ts
import { z } from "zod";

export const mcqSchema = z
  .object({
    stem: z.string().min(1),
    options: z.array(z.string().min(1)).min(3).max(5),
    correctIndex: z.number().int().min(0),
    why: z.string().min(1),
  })
  .refine((m) => m.correctIndex < m.options.length, {
    message: "correctIndex out of range",
  });

export const conceptSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  teachingNotes: z.string().default(""),
  mcqs: z.array(mcqSchema).default([]),
  media: z
    .object({
      type: z.enum(["diagram", "image", "video"]),
      src: z.string().min(1),
      alt: z.string().min(1),
    })
    .optional(),
});

export const unitSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  goal: z.string().min(1),
  estimatedMinutes: z.number().int().positive(),
  examPassThreshold: z.number().min(0).max(1).default(0.8),
  concepts: z.array(conceptSchema).min(1),
});

export const courseSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  title: z.object({ he: z.string().min(1), en: z.string().min(1) }),
  shelf: z.enum(["basics", "applied", "cert"]),
  status: z.enum(["live", "coming_soon"]),
  description: z.string().min(1),
  estimatedHours: z.number().positive(),
  units: z.array(unitSchema).default([]),
});

export type Mcq = z.infer<typeof mcqSchema>;
export type Concept = z.infer<typeof conceptSchema>;
export type Unit = z.infer<typeof unitSchema>;
export type Course = z.infer<typeof courseSchema>;
export type Shelf = Course["shelf"];
export type CourseStatus = Course["status"];
```

- [ ] **Step 4: Run tests** → `npm test -- content-schema` → Expected: 5 passed.

- [ ] **Step 5: Commit**

```bash
git add src/lib/content/schema.ts tests/content-schema.test.ts
git commit -m "feat: zod schema for course content files"
```

---

### Task 4: Content loader

**Files:**
- Create: `src/lib/content/load.ts`
- Test: `tests/content-load.test.ts`, fixtures `tests/fixtures/courses/good.json`, `tests/fixtures/courses/bad.json`

**Interfaces:**
- Consumes: `courseSchema`, `Course`, `Shelf` from Task 3.
- Produces:
  - `loadCourses(dir?: string): Course[]` — reads all `*.json` in dir (default `content/courses`), validates, **throws with filename** on invalid, sorts live-first then by `title.he`.
  - `getCourse(slug: string, dir?: string): Course | undefined`
  - `groupByShelf(courses: Course[]): Record<Shelf, Course[]>`
  - `SHELF_LABELS: Record<Shelf, string>` — Hebrew shelf headings.

- [ ] **Step 1: Fixtures**

`tests/fixtures/courses/good.json`:
```json
{
  "slug": "good-course",
  "title": { "he": "קורס תקין", "en": "Good Course" },
  "shelf": "basics",
  "status": "live",
  "description": "קורס לבדיקות.",
  "estimatedHours": 5,
  "units": [
    {
      "id": "u1",
      "title": "יחידה",
      "goal": "מטרה",
      "estimatedMinutes": 30,
      "concepts": [{ "id": "c1", "title": "מושג", "teachingNotes": "הערות." }]
    }
  ]
}
```

`tests/fixtures/courses/bad.json`:
```json
{ "slug": "BAD SLUG!", "title": { "he": "רע" } }
```

- [ ] **Step 2: Write the failing tests**

`tests/content-load.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { loadCourses, getCourse, groupByShelf, SHELF_LABELS } from "@/lib/content/load";

const FIXTURES = path.join(__dirname, "fixtures", "courses");

function dirWithOnly(file: string): string {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "courses-"));
  fs.copyFileSync(path.join(FIXTURES, file), path.join(tmp, file));
  return tmp;
}

describe("content loader", () => {
  it("loads and validates good courses", () => {
    const courses = loadCourses(dirWithOnly("good.json"));
    expect(courses).toHaveLength(1);
    expect(courses[0].slug).toBe("good-course");
  });

  it("throws with the filename for invalid course files", () => {
    expect(() => loadCourses(dirWithOnly("bad.json"))).toThrow(/bad\.json/);
  });

  it("getCourse finds by slug and returns undefined otherwise", () => {
    const dir = dirWithOnly("good.json");
    expect(getCourse("good-course", dir)?.title.en).toBe("Good Course");
    expect(getCourse("nope", dir)).toBeUndefined();
  });

  it("groupByShelf buckets courses and SHELF_LABELS covers all shelves", () => {
    const courses = loadCourses(dirWithOnly("good.json"));
    const grouped = groupByShelf(courses);
    expect(grouped.basics).toHaveLength(1);
    expect(grouped.applied).toEqual([]);
    expect(grouped.cert).toEqual([]);
    for (const shelf of ["basics", "applied", "cert"] as const) {
      expect(SHELF_LABELS[shelf].length).toBeGreaterThan(0);
    }
  });
});
```

- [ ] **Step 3: Run to verify failure** → `npm test -- content-load` → Expected: FAIL (module not found).

- [ ] **Step 4: Implement loader**

`src/lib/content/load.ts`:
```ts
import fs from "node:fs";
import path from "node:path";
import { courseSchema, type Course, type Shelf } from "./schema";

const DEFAULT_DIR = path.join(process.cwd(), "content", "courses");

export const SHELF_LABELS: Record<Shelf, string> = {
  basics: "יסודות",
  applied: "AI מעשי",
  cert: "הכנה להסמכות",
};

export function loadCourses(dir: string = DEFAULT_DIR): Course[] {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json"));
  const courses = files.map((file) => {
    const raw = fs.readFileSync(path.join(dir, file), "utf-8");
    const parsed = courseSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      throw new Error(`Invalid course file ${file}: ${parsed.error.message}`);
    }
    return parsed.data;
  });
  return courses.sort((a, b) => {
    if (a.status !== b.status) return a.status === "live" ? -1 : 1;
    return a.title.he.localeCompare(b.title.he, "he");
  });
}

export function getCourse(slug: string, dir: string = DEFAULT_DIR): Course | undefined {
  return loadCourses(dir).find((c) => c.slug === slug);
}

export function groupByShelf(courses: Course[]): Record<Shelf, Course[]> {
  const grouped: Record<Shelf, Course[]> = { basics: [], applied: [], cert: [] };
  for (const course of courses) grouped[course.shelf].push(course);
  return grouped;
}
```

- [ ] **Step 5: Run tests** → `npm test` → Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add src/lib/content/load.ts tests/content-load.test.ts tests/fixtures
git commit -m "feat: course content loader with validation and shelf grouping"
```

---

### Task 5: Seed real course files

**Files:**
- Create: `content/courses/build-ai-agents.json`, `content/courses/ai-basics.json`, `content/courses/python-for-ai.json`, `content/courses/ncp-aai-prep.json`, `content/courses/rag-deep-dive.json`, `content/courses/prompting.json`
- Test: `tests/content-real.test.ts`

**Interfaces:**
- Consumes: `loadCourses` (Task 4).
- Produces: the real catalog. Only `build-ai-agents` is `live` (with a first real unit); others `coming_soon` (spec: content lands in build steps 3-4).

- [ ] **Step 1: Write the failing test**

`tests/content-real.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { loadCourses } from "@/lib/content/load";

describe("real course files", () => {
  it("all validate, exactly one is live in phase 1", () => {
    const courses = loadCourses(); // default dir = content/courses
    expect(courses.length).toBe(6);
    const live = courses.filter((c) => c.status === "live");
    expect(live.map((c) => c.slug)).toEqual(["build-ai-agents"]);
    expect(live[0].units.length).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: Run to verify failure** → `npm test -- content-real` → Expected: FAIL (dir empty/missing).

- [ ] **Step 3: Create the six files**

`content/courses/build-ai-agents.json`:
```json
{
  "slug": "build-ai-agents",
  "title": { "he": "בניית סוכני AI מקצה לקצה", "en": "Build AI Agents End-to-End" },
  "shelf": "applied",
  "status": "live",
  "description": "איך בונים סוכן AI אמיתי — מהרעיון, דרך הכלים והלולאות, ועד מוצר עובד. מבוסס על עבודה אמיתית, לא על תיאוריה.",
  "estimatedHours": 12,
  "units": [
    {
      "id": "what-is-an-agent",
      "title": "מה זה בכלל סוכן?",
      "goal": "אחרי היחידה הזו תוכלו להסביר מה הופך מודל שפה לסוכן, ולזהות את החלקים של לולאת סוכן.",
      "estimatedMinutes": 40,
      "concepts": [
        {
          "id": "llm-vs-agent",
          "title": "ההבדל בין מודל שפה לסוכן",
          "teachingNotes": "מודל שפה (LLM) מקבל טקסט ומחזיר טקסט — שיחה אחת, בלי זיכרון ובלי יכולת לפעול בעולם. סוכן (Agent) הוא מודל שפה שעטפו אותו בלולאה: הוא מקבל מטרה, בוחר פעולה (למשל להריץ כלי או לחפש מידע), רואה את התוצאה, ומחליט מה הצעד הבא — עד שהמטרה הושגה. ההבדל המהותי: לסוכן יש כלים (tools) ולולאת החלטות, לא רק תשובות.",
          "mcqs": [
            {
              "stem": "מה הופך מודל שפה לסוכן?",
              "options": [
                "מודל גדול יותר עם יותר פרמטרים",
                "לולאת החלטות עם גישה לכלים",
                "זיכרון גדול יותר לשיחה",
                "אימון על נתונים חדשים יותר"
              ],
              "correctIndex": 1,
              "why": "הגודל, הזיכרון והאימון משפרים מודל — אבל רק לולאה שבוחרת פעולות ומשתמשת בכלים הופכת אותו לסוכן."
            }
          ]
        },
        {
          "id": "agent-loop-parts",
          "title": "החלקים של לולאת הסוכן",
          "teachingNotes": "לולאת סוכן בסיסית מורכבת מארבעה חלקים: מטרה (מה מנסים להשיג), החלטה (המודל בוחר את הפעולה הבאה), פעולה (הרצת כלי — חיפוש, קריאת קובץ, קריאה ל-API), ותצפית (התוצאה חוזרת למודל). הלולאה רצה שוב ושוב עד שהמודל מחליט שהמטרה הושגה. כשמוסיפים תנאי עצירה ובדיקות איכות — מקבלים סוכן שאפשר לסמוך עליו.",
          "mcqs": [
            {
              "stem": "באיזה שלב בלולאה הסוכן רואה את תוצאת הכלי שהריץ?",
              "options": ["מטרה", "החלטה", "פעולה", "תצפית"],
              "correctIndex": 3,
              "why": "התצפית (Observation) היא השלב שבו תוצאת הפעולה חוזרת למודל, והוא מחליט לפיה מה הצעד הבא."
            }
          ]
        }
      ]
    }
  ]
}
```

`content/courses/ai-basics.json`:
```json
{
  "slug": "ai-basics",
  "title": { "he": "יסודות הבינה המלאכותית", "en": "AI Basics" },
  "shelf": "basics",
  "status": "coming_soon",
  "description": "מאפס להבנה אמיתית: מה זה מודל שפה, איך הוא חושב, ומה אפשר (ואי אפשר) לעשות איתו.",
  "estimatedHours": 8,
  "units": []
}
```

`content/courses/python-for-ai.json`:
```json
{
  "slug": "python-for-ai",
  "title": { "he": "פייתון ל-AI", "en": "Python for AI" },
  "shelf": "basics",
  "status": "coming_soon",
  "description": "רק הפייתון שצריך בשביל AI — בלי סיבוכים מיותרים. תרגול אמיתי ב-Google Colab.",
  "estimatedHours": 10,
  "units": []
}
```

`content/courses/ncp-aai-prep.json`:
```json
{
  "slug": "ncp-aai-prep",
  "title": { "he": "הכנה להסמכת NCP-AAI", "en": "NVIDIA NCP-AAI Prep" },
  "shelf": "cert",
  "status": "coming_soon",
  "description": "הכנה ממוקדת למבחן ההסמכה של NVIDIA בסוכני AI — כולל תרגול בניסוח שאלות המבחן.",
  "estimatedHours": 15,
  "units": []
}
```

`content/courses/rag-deep-dive.json`:
```json
{
  "slug": "rag-deep-dive",
  "title": { "he": "צלילה לעומק RAG", "en": "RAG Deep-Dive" },
  "shelf": "applied",
  "status": "coming_soon",
  "description": "לחבר מודלים למידע שלכם: אחזור, אינדוקס, והערכת איכות של מערכות RAG.",
  "estimatedHours": 9,
  "units": []
}
```

`content/courses/prompting.json`:
```json
{
  "slug": "prompting",
  "title": { "he": "הנדסת פרומפטים", "en": "Prompt Engineering" },
  "shelf": "applied",
  "status": "coming_soon",
  "description": "לכתוב הוראות שמודלים באמת מבינים — טכניקות שעובדות ב-2026, לא טריקים ישנים.",
  "estimatedHours": 6,
  "units": []
}
```

- [ ] **Step 4: Run tests** → `npm test` → Expected: all pass (6 courses, one live).

- [ ] **Step 5: Commit**

```bash
git add content tests/content-real.test.ts
git commit -m "feat: seed catalog with 6 courses (agents course live with first unit)"
```

---

### Task 6: Prisma schema + db client

**Files:**
- Create: `prisma/schema.prisma`, `src/lib/db.ts`, `.env.example`
- Modify: `.gitignore` (ensure `.env*` ignored except `.env.example`)

**Interfaces:**
- Produces: Prisma models `User`, `Enrollment`, `NotifyRequest`; `db` singleton (`src/lib/db.ts`). Lib functions in Tasks 7-9 accept a `DbClient` structural type so tests never need a real DB.

- [ ] **Step 1: Prisma schema**

`prisma/schema.prisma`:
```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

model User {
  id          String   @id @default(cuid())
  clerkId     String   @unique
  email       String
  background  String?  // student's field/world — Phase 2 analogy personalization
  createdAt   DateTime @default(now())
  enrollments Enrollment[]
  notifies    NotifyRequest[]
}

model Enrollment {
  id         String   @id @default(cuid())
  userId     String
  courseSlug String
  createdAt  DateTime @default(now())
  user       User     @relation(fields: [userId], references: [id])

  @@unique([userId, courseSlug])
}

model NotifyRequest {
  id         String   @id @default(cuid())
  userId     String
  courseSlug String
  createdAt  DateTime @default(now())
  user       User     @relation(fields: [userId], references: [id])

  @@unique([userId, courseSlug])
}
```

- [ ] **Step 2: db client singleton**

`src/lib/db.ts`:
```ts
import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const db = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;
```

- [ ] **Step 3: Env example**

`.env.example`:
```bash
# New FREE Neon project "ai-academy" — https://neon.tech
# Never reuse another project's DATABASE_URL.
DATABASE_URL="postgresql://user:password@host/db?sslmode=require"

# Clerk app "AI Academy" (free tier) — https://dashboard.clerk.com
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY="pk_test_..."
CLERK_SECRET_KEY="sk_test_..."
```

- [ ] **Step 4: Verify without a live DB**

Run: `npx prisma validate` → Expected: "The schema … is valid".
Run: `npx prisma generate` → Expected: client generated.
Run: `npm test` → Expected: all still pass.

(First real migration happens at env-setup time: `npx prisma migrate dev --name init` — listed in Task 10's README.)

- [ ] **Step 5: Commit**

```bash
git add prisma src/lib/db.ts .env.example .gitignore
git commit -m "feat: prisma schema (User, Enrollment, NotifyRequest) and db client"
```

---

### Task 7: Clerk auth + user sync

**Files:**
- Create: `src/middleware.ts`, `src/app/sign-in/[[...sign-in]]/page.tsx`, `src/app/sign-up/[[...sign-up]]/page.tsx`, `src/lib/users.ts`
- Modify: `src/app/layout.tsx` (ClerkProvider + heIL + header)
- Test: `tests/users.test.ts`

**Interfaces:**
- Consumes: `db` typing pattern from Task 6.
- Produces:
  - `type UserDb` — structural type `{ user: { upsert: Function } }` narrow enough for tests.
  - `getOrCreateUser(db: UserDb, clerkId: string, email: string): Promise<{ id: string }>` — upsert by clerkId. Tasks 8-9 call this in routes.
  - Protected route matcher: `/dashboard(.*)`, `/api/enroll(.*)`, `/api/notify(.*)` require auth.

- [ ] **Step 1: Write the failing test**

`tests/users.test.ts`:
```ts
import { describe, it, expect, vi } from "vitest";
import { getOrCreateUser } from "@/lib/users";

describe("getOrCreateUser", () => {
  it("upserts by clerkId and returns the row", async () => {
    const upsert = vi.fn().mockResolvedValue({ id: "u_1", clerkId: "ck_1" });
    const fakeDb = { user: { upsert } };

    const user = await getOrCreateUser(fakeDb, "ck_1", "gal@example.com");

    expect(user.id).toBe("u_1");
    expect(upsert).toHaveBeenCalledWith({
      where: { clerkId: "ck_1" },
      update: { email: "gal@example.com" },
      create: { clerkId: "ck_1", email: "gal@example.com" },
    });
  });
});
```

- [ ] **Step 2: Run to verify failure** → `npm test -- users` → Expected: FAIL (module not found).

- [ ] **Step 3: Implement**

`src/lib/users.ts`:
```ts
export type UserDb = {
  user: {
    upsert: (args: {
      where: { clerkId: string };
      update: { email: string };
      create: { clerkId: string; email: string };
    }) => Promise<{ id: string }>;
  };
};

export async function getOrCreateUser(
  db: UserDb,
  clerkId: string,
  email: string,
): Promise<{ id: string }> {
  return db.user.upsert({
    where: { clerkId },
    update: { email },
    create: { clerkId, email },
  });
}
```

`src/middleware.ts`:
```ts
import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

const isProtected = createRouteMatcher(["/dashboard(.*)", "/api/enroll(.*)", "/api/notify(.*)"]);

export default clerkMiddleware(async (auth, req) => {
  if (isProtected(req)) await auth.protect();
});

export const config = {
  matcher: ["/((?!_next|.*\\..*).*)", "/(api|trpc)(.*)"],
};
```

`src/app/sign-in/[[...sign-in]]/page.tsx`:
```tsx
import { SignIn } from "@clerk/nextjs";

export default function SignInPage() {
  return <div className="flex justify-center py-16"><SignIn /></div>;
}
```

`src/app/sign-up/[[...sign-up]]/page.tsx`:
```tsx
import { SignUp } from "@clerk/nextjs";

export default function SignUpPage() {
  return <div className="flex justify-center py-16"><SignUp /></div>;
}
```

Update `src/app/layout.tsx` (wrap with ClerkProvider + Hebrew localization + header):
```tsx
import type { Metadata } from "next";
import { Heebo } from "next/font/google";
import { ClerkProvider, SignedIn, SignedOut, SignInButton, UserButton } from "@clerk/nextjs";
import { heIL } from "@clerk/localizations";
import Link from "next/link";
import "./globals.css";

const heebo = Heebo({ subsets: ["hebrew", "latin"] });

export const metadata: Metadata = {
  title: "AI Academy — לומדים AI בעברית",
  description: "מורה AI פרטי שמלמד אתכם בינה מלאכותית, צעד אחר צעד, בעברית.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <ClerkProvider localization={heIL}>
      <html lang="he" dir="rtl">
        <body className={`${heebo.className} min-h-screen bg-zinc-950 text-zinc-100 antialiased`}>
          <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
            <Link href="/" className="text-lg font-bold">AI Academy</Link>
            <nav className="flex items-center gap-4">
              <Link href="/catalog" className="text-sm text-zinc-300 hover:text-white">הקורסים</Link>
              <SignedIn>
                <Link href="/dashboard" className="text-sm text-zinc-300 hover:text-white">האזור שלי</Link>
                <UserButton />
              </SignedIn>
              <SignedOut>
                <SignInButton mode="modal">
                  <button className="rounded-lg bg-white px-3 py-1.5 text-sm font-medium text-zinc-900">התחברות</button>
                </SignInButton>
              </SignedOut>
            </nav>
          </header>
          <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
        </body>
      </html>
    </ClerkProvider>
  );
}
```

Note: `tests/layout.test.tsx` from Task 2 now needs updating — the root element is `ClerkProvider`, not `html`. Replace the test body with:
```tsx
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
```

- [ ] **Step 4: Run tests** → `npm test` → Expected: all pass.
Run: `npm run build` → Expected: succeeds (Clerk components render without keys at build; runtime needs `.env.local`).

- [ ] **Step 5: Commit**

```bash
git add src/middleware.ts src/app/sign-in src/app/sign-up src/lib/users.ts src/app/layout.tsx tests/users.test.ts tests/layout.test.tsx
git commit -m "feat: Clerk auth with Hebrew localization and user upsert"
```

---

### Task 8: Enrollment (lib + API + button)

**Files:**
- Create: `src/lib/enroll.ts`, `src/app/api/enroll/route.ts`, `src/components/EnrollButton.tsx`
- Test: `tests/enroll.test.ts`

**Interfaces:**
- Consumes: `getOrCreateUser` (Task 7), `getCourse` (Task 4).
- Produces:
  - `type EnrollDb` — `{ enrollment: { upsert, findMany } }` structural type.
  - `enrollUser(db: EnrollDb, userId: string, course: Course | undefined): Promise<{ ok: true } | { ok: false; error: string }>` — rejects unknown slugs and `coming_soon` courses.
  - `getEnrolledSlugs(db: EnrollDb, userId: string): Promise<string[]>` — Task 10's dashboard consumes this.
  - `POST /api/enroll` body `{ slug: string }` → `{ ok: true }` | 400/401.
  - `<EnrollButton slug={string} enrolled={boolean} />` client component.

- [ ] **Step 1: Write the failing tests**

`tests/enroll.test.ts`:
```ts
import { describe, it, expect, vi } from "vitest";
import { enrollUser, getEnrolledSlugs } from "@/lib/enroll";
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

describe("getEnrolledSlugs", () => {
  it("returns the user's course slugs", async () => {
    expect(await getEnrolledSlugs(fakeDb(), "u_1")).toEqual(["live-c"]);
  });
});
```

- [ ] **Step 2: Run to verify failure** → `npm test -- enroll` → Expected: FAIL.

- [ ] **Step 3: Implement**

`src/lib/enroll.ts`:
```ts
import type { Course } from "./content/schema";

export type EnrollDb = {
  enrollment: {
    upsert: (args: {
      where: { userId_courseSlug: { userId: string; courseSlug: string } };
      update: Record<string, never>;
      create: { userId: string; courseSlug: string };
    }) => Promise<unknown>;
    findMany: (args: {
      where: { userId: string };
    }) => Promise<Array<{ courseSlug: string }>>;
  };
};

export type EnrollResult = { ok: true } | { ok: false; error: string };

export async function enrollUser(
  db: EnrollDb,
  userId: string,
  course: Course | undefined,
): Promise<EnrollResult> {
  if (!course) return { ok: false, error: "course_not_found" };
  if (course.status !== "live") return { ok: false, error: "course_not_live" };
  await db.enrollment.upsert({
    where: { userId_courseSlug: { userId, courseSlug: course.slug } },
    update: {},
    create: { userId, courseSlug: course.slug },
  });
  return { ok: true };
}

export async function getEnrolledSlugs(db: EnrollDb, userId: string): Promise<string[]> {
  const rows = await db.enrollment.findMany({ where: { userId } });
  return rows.map((r) => r.courseSlug);
}
```

`src/app/api/enroll/route.ts`:
```ts
import { NextResponse } from "next/server";
import { auth, currentUser } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { getOrCreateUser } from "@/lib/users";
import { enrollUser } from "@/lib/enroll";
import { getCourse } from "@/lib/content/load";

export async function POST(req: Request) {
  const { userId: clerkId } = await auth();
  if (!clerkId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const clerkUser = await currentUser();
  const email = clerkUser?.emailAddresses[0]?.emailAddress ?? "";
  const user = await getOrCreateUser(db, clerkId, email);

  const { slug } = (await req.json()) as { slug?: string };
  const result = await enrollUser(db, user.id, slug ? getCourse(slug) : undefined);

  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ ok: true });
}
```

`src/components/EnrollButton.tsx`:
```tsx
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function EnrollButton({ slug, enrolled }: { slug: string; enrolled: boolean }) {
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  if (enrolled) {
    return <span className="rounded-lg bg-emerald-900/50 px-4 py-2 text-emerald-300">רשומים לקורס ✓</span>;
  }

  async function enroll() {
    setBusy(true);
    const res = await fetch("/api/enroll", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug }),
    });
    setBusy(false);
    if (res.ok) router.refresh();
  }

  return (
    <button
      onClick={enroll}
      disabled={busy}
      className="rounded-lg bg-white px-4 py-2 font-medium text-zinc-900 disabled:opacity-50"
    >
      {busy ? "נרשמים..." : "הרשמה לקורס"}
    </button>
  );
}
```

- [ ] **Step 4: Run tests** → `npm test` → Expected: all pass. `npm run build` → succeeds.

- [ ] **Step 5: Commit**

```bash
git add src/lib/enroll.ts src/app/api/enroll src/components/EnrollButton.tsx tests/enroll.test.ts
git commit -m "feat: enrollment lib, API route, and enroll button"
```

---

### Task 9: Notify-me (lib + API + button)

**Files:**
- Create: `src/lib/notify.ts`, `src/app/api/notify/route.ts`, `src/components/NotifyButton.tsx`
- Test: `tests/notify.test.ts`

**Interfaces:**
- Consumes: `getOrCreateUser` (Task 7), `getCourse` (Task 4).
- Produces:
  - `type NotifyDb` — `{ notifyRequest: { upsert } }` structural type.
  - `requestNotify(db: NotifyDb, userId: string, course: Course | undefined): Promise<{ ok: true } | { ok: false; error: string }>` — only valid for `coming_soon` courses.
  - `POST /api/notify` body `{ slug: string }`.
  - `<NotifyButton slug={string} />` client component with "נרשמת ✓" done-state.

- [ ] **Step 1: Write the failing tests**

`tests/notify.test.ts`:
```ts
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
```

- [ ] **Step 2: Run to verify failure** → `npm test -- notify` → Expected: FAIL.

- [ ] **Step 3: Implement**

`src/lib/notify.ts`:
```ts
import type { Course } from "./content/schema";

export type NotifyDb = {
  notifyRequest: {
    upsert: (args: {
      where: { userId_courseSlug: { userId: string; courseSlug: string } };
      update: Record<string, never>;
      create: { userId: string; courseSlug: string };
    }) => Promise<unknown>;
  };
};

export async function requestNotify(
  db: NotifyDb,
  userId: string,
  course: Course | undefined,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!course) return { ok: false, error: "course_not_found" };
  if (course.status === "live") return { ok: false, error: "course_is_live" };
  await db.notifyRequest.upsert({
    where: { userId_courseSlug: { userId, courseSlug: course.slug } },
    update: {},
    create: { userId, courseSlug: course.slug },
  });
  return { ok: true };
}
```

`src/app/api/notify/route.ts`:
```ts
import { NextResponse } from "next/server";
import { auth, currentUser } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { getOrCreateUser } from "@/lib/users";
import { requestNotify } from "@/lib/notify";
import { getCourse } from "@/lib/content/load";

export async function POST(req: Request) {
  const { userId: clerkId } = await auth();
  if (!clerkId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const clerkUser = await currentUser();
  const email = clerkUser?.emailAddresses[0]?.emailAddress ?? "";
  const user = await getOrCreateUser(db, clerkId, email);

  const { slug } = (await req.json()) as { slug?: string };
  const result = await requestNotify(db, user.id, slug ? getCourse(slug) : undefined);

  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ ok: true });
}
```

`src/components/NotifyButton.tsx`:
```tsx
"use client";

import { useState } from "react";

export function NotifyButton({ slug }: { slug: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");

  async function notify() {
    setState("busy");
    const res = await fetch("/api/notify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug }),
    });
    setState(res.ok ? "done" : "idle");
  }

  if (state === "done") {
    return <span className="text-sm text-emerald-300">נעדכן אתכם כשהקורס ייפתח ✓</span>;
  }
  return (
    <button
      onClick={notify}
      disabled={state === "busy"}
      className="rounded-lg border border-zinc-600 px-3 py-1.5 text-sm text-zinc-200 hover:border-zinc-400 disabled:opacity-50"
    >
      עדכנו אותי
    </button>
  );
}
```

- [ ] **Step 4: Run tests** → `npm test` → Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/notify.ts src/app/api/notify src/components/NotifyButton.tsx tests/notify.test.ts
git commit -m "feat: notify-me demand capture for coming-soon courses"
```

---

### Task 10: Catalog, course page, dashboard, landing

**Files:**
- Create: `src/components/CourseCard.tsx`, `src/app/catalog/page.tsx`, `src/app/courses/[slug]/page.tsx`, `src/app/dashboard/page.tsx`, `README.md`
- Modify: `src/app/page.tsx` (landing)
- Test: `tests/course-card.test.tsx`

**Interfaces:**
- Consumes: `loadCourses`, `getCourse`, `groupByShelf`, `SHELF_LABELS` (Task 4); `getEnrolledSlugs` (Task 8); `EnrollButton`, `NotifyButton` (Tasks 8-9); `getOrCreateUser` (Task 7).
- Produces: the complete Phase 1 UI. Course page links each unit to `/learn/{slug}/{unitId}` — the Phase 2 tutor route (dead link styled as "בקרוב" for now).

- [ ] **Step 1: Write the failing component test**

`tests/course-card.test.tsx`:
```tsx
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
```

- [ ] **Step 2: Run to verify failure** → `npm test -- course-card` → Expected: FAIL.

- [ ] **Step 3: Implement CourseCard**

`src/components/CourseCard.tsx`:
```tsx
import Link from "next/link";
import type { Course } from "@/lib/content/schema";
import { NotifyButton } from "./NotifyButton";

export function CourseCard({ course }: { course: Course }) {
  const body = (
    <div className="flex h-full flex-col rounded-xl border border-zinc-800 bg-zinc-900/60 p-5 transition hover:border-zinc-600">
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-lg font-semibold">{course.title.he}</h3>
        {course.status === "coming_soon" && (
          <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-xs text-zinc-400">בקרוב</span>
        )}
      </div>
      <p className="ltr text-xs text-zinc-500">{course.title.en}</p>
      <p className="mt-2 flex-1 text-sm text-zinc-300">{course.description}</p>
      <div className="mt-4 flex items-center justify-between">
        <span className="text-xs text-zinc-400">~{course.estimatedHours} שעות</span>
        {course.status === "coming_soon" && <NotifyButton slug={course.slug} />}
      </div>
    </div>
  );

  if (course.status === "live") {
    return <Link href={`/courses/${course.slug}`}>{body}</Link>;
  }
  return body;
}
```

- [ ] **Step 4: Run tests** → `npm test -- course-card` → Expected: PASS.

- [ ] **Step 5: Catalog page**

`src/app/catalog/page.tsx`:
```tsx
import { loadCourses, groupByShelf, SHELF_LABELS } from "@/lib/content/load";
import { CourseCard } from "@/components/CourseCard";
import type { Shelf } from "@/lib/content/schema";

const SHELF_ORDER: Shelf[] = ["basics", "applied", "cert"];

export default function CatalogPage() {
  const grouped = groupByShelf(loadCourses());

  return (
    <div className="space-y-10">
      <h1 className="text-3xl font-bold">הקורסים שלנו</h1>
      {SHELF_ORDER.map((shelf) => (
        <section key={shelf}>
          <h2 className="mb-4 text-xl font-semibold text-zinc-200">{SHELF_LABELS[shelf]}</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {grouped[shelf].map((course) => (
              <CourseCard key={course.slug} course={course} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
```

- [ ] **Step 6: Course detail page**

`src/app/courses/[slug]/page.tsx`:
```tsx
import { notFound } from "next/navigation";
import { auth, currentUser } from "@clerk/nextjs/server";
import { getCourse } from "@/lib/content/load";
import { db } from "@/lib/db";
import { getOrCreateUser } from "@/lib/users";
import { getEnrolledSlugs } from "@/lib/enroll";
import { EnrollButton } from "@/components/EnrollButton";

export default async function CoursePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const course = getCourse(slug);
  if (!course || course.status !== "live") notFound();

  let enrolled = false;
  const { userId: clerkId } = await auth();
  if (clerkId) {
    const clerkUser = await currentUser();
    const user = await getOrCreateUser(db, clerkId, clerkUser?.emailAddresses[0]?.emailAddress ?? "");
    enrolled = (await getEnrolledSlugs(db, user.id)).includes(slug);
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold">{course.title.he}</h1>
        <p className="ltr text-sm text-zinc-500">{course.title.en}</p>
        <p className="mt-3 max-w-2xl text-zinc-300">{course.description}</p>
        <p className="mt-2 text-sm text-zinc-400">זמן משוער: ~{course.estimatedHours} שעות</p>
        <div className="mt-5">
          <EnrollButton slug={course.slug} enrolled={enrolled} />
        </div>
      </div>

      <section>
        <h2 className="mb-4 text-xl font-semibold">תוכנית הלימודים</h2>
        <ol className="space-y-3">
          {course.units.map((unit, i) => (
            <li key={unit.id} className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-4">
              <div className="flex items-center justify-between">
                <h3 className="font-medium">יחידה {i + 1}: {unit.title}</h3>
                <span className="text-xs text-zinc-500">~{unit.estimatedMinutes} דקות · {unit.concepts.length} מושגים</span>
              </div>
              <p className="mt-1 text-sm text-zinc-400">{unit.goal}</p>
              <span className="mt-2 inline-block text-xs text-zinc-500">הלמידה עם המורה — בקרוב</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
```

- [ ] **Step 7: Dashboard**

`src/app/dashboard/page.tsx`:
```tsx
import Link from "next/link";
import { auth, currentUser } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { getOrCreateUser } from "@/lib/users";
import { getEnrolledSlugs } from "@/lib/enroll";
import { getCourse } from "@/lib/content/load";

export default async function DashboardPage() {
  const { userId: clerkId } = await auth();
  if (!clerkId) return null; // middleware redirects; safety net

  const clerkUser = await currentUser();
  const user = await getOrCreateUser(db, clerkId, clerkUser?.emailAddresses[0]?.emailAddress ?? "");
  const slugs = await getEnrolledSlugs(db, user.id);
  const courses = slugs.map((s) => getCourse(s)).filter((c) => c !== undefined);

  return (
    <div className="space-y-8">
      <h1 className="text-3xl font-bold">האזור שלי</h1>
      {courses.length === 0 ? (
        <div className="rounded-xl border border-zinc-800 p-8 text-center">
          <p className="text-zinc-300">עדיין לא נרשמתם לאף קורס.</p>
          <Link href="/catalog" className="mt-3 inline-block rounded-lg bg-white px-4 py-2 font-medium text-zinc-900">
            לקטלוג הקורסים
          </Link>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {courses.map((course) => (
            <Link key={course.slug} href={`/courses/${course.slug}`}
              className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5 hover:border-zinc-600">
              <h3 className="font-semibold">{course.title.he}</h3>
              <p className="mt-1 text-sm text-zinc-400">ההתקדמות תופיע כאן כשנפתח את הלמידה</p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 8: Landing page**

`src/app/page.tsx`:
```tsx
import Link from "next/link";
import { loadCourses } from "@/lib/content/load";
import { CourseCard } from "@/components/CourseCard";

export default function LandingPage() {
  const featured = loadCourses().filter((c) => c.status === "live").slice(0, 3);

  return (
    <div className="space-y-14">
      <section className="py-10 text-center">
        <h1 className="text-4xl font-bold leading-tight sm:text-5xl">
          לומדים AI בעברית,
          <br />
          עם מורה פרטי שלא מוותר לכם
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-zinc-300">
          לא סרטונים. מורה AI שמלמד מושג אחד בכל פעם, בודק שהבנתם, וחוזר על מה ששכחתם —
          עד שאתם באמת יודעים.
        </p>
        <Link href="/catalog" className="mt-6 inline-block rounded-lg bg-white px-6 py-3 font-semibold text-zinc-900">
          להתחיל ללמוד בחינם
        </Link>
      </section>

      <section>
        <h2 className="mb-4 text-xl font-semibold">קורסים פתוחים</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {featured.map((course) => (
            <CourseCard key={course.slug} course={course} />
          ))}
        </div>
      </section>
    </div>
  );
}
```

- [ ] **Step 9: README**

`README.md`:
```markdown
# AI Academy (working name)

Hebrew-first AI learning app — an AI tutor teaching with the verified Teacher loop.
Spec: `docs/superpowers/specs/2026-07-20-hebrew-ai-learning-app-design.md`.

## Setup

1. `npm install`
2. Create a **new free Neon project** ("ai-academy") at https://neon.tech — never reuse
   another project's DATABASE_URL.
3. Create a **Clerk app** ("AI Academy", free tier) at https://dashboard.clerk.com.
4. `cp .env.example .env.local` and fill in the three values.
5. `npx prisma migrate dev --name init`
6. `npm run dev` → http://localhost:3000

## Commands

- `npm test` — Vitest suite (no DB needed)
- `npm run build` — production build
- `npx prisma studio` — inspect data

## Content

Courses live in `content/courses/*.json`, validated by `src/lib/content/schema.ts`.
Invalid files fail tests and the build. Only content from these files may be taught.
```

- [ ] **Step 10: Full verification**

Run: `npm test` → Expected: all pass.
Run: `npm run build` → Expected: succeeds.
Manual (requires `.env.local` + migrated Neon DB): `npm run dev`, then in a real browser verify — RTL layout, catalog shows 3 shelves with 1 live + 5 coming-soon, notify-me works signed-in, enroll works, dashboard lists the course. (Per Gal's rule: verify UI in a real browser with a screenshot before claiming done.)

- [ ] **Step 11: Commit**

```bash
git add src/app src/components README.md tests/course-card.test.tsx
git commit -m "feat: catalog, course page, dashboard, and Hebrew landing page"
```

---

## Self-Review Notes

- **Spec coverage (Phase 1 scope):** RTL Hebrew UI ✓, catalog with shelves + hours + notify-me ✓, course page with syllabus ✓, dashboard ✓, Clerk ✓, portable stack (no Vercel-only services) ✓, content-as-validated-files ✓, `User.background` field reserved for Phase 2 personalization ✓, no billing ✓, no AI calls ✓. Deliberately deferred to Phase 2+: tutor loop, examiner, router, recap/warm-up, LangSmith, streaks, intro videos, remaining course content.
- **Type consistency:** `Course`/`Shelf` types flow from Task 3 → 4 → 8/9/10; `getOrCreateUser(db, clerkId, email)` signature identical in Tasks 7, 8, 9, 10; `userId_courseSlug` compound-unique name matches Prisma's generated name for `@@unique([userId, courseSlug])`.
- **Placeholder scan:** none — all code complete; "בקרוב" strings are product copy, not plan gaps.
