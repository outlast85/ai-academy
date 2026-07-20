# AI Academy Phase 2A — Tutor Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The complete server-side tutor engine — teacher config (ported from /teacher), intent router, tutor turn state machine, fresh-context examiner, recap/warm-up, and progress gates — fully unit-tested against injected fake models, plus one real-model smoke script. No API routes, no UI (Phase 2B).

**Architecture:** Pure-ish state machine. All model access goes through two injected function types (`TextGen`, `Classify`) so every engine test is deterministic and model-free; the production implementations wrap the Vercel AI SDK (`ai` + `@ai-sdk/anthropic`). Session state is a zod-validated JSON blob on `ChatSession`. All DB writes are returned as *effects* from pure functions and applied by a thin persistence layer using the same structural-DI pattern as Phase 1. Time is always a `now: Date` parameter — never `Date.now()` inside engine code.

**Tech Stack:** Vercel AI SDK (`ai`, `@ai-sdk/anthropic`), zod, Prisma 7 (5 new models), Vitest.

## Global Constraints

- **Model roles (dev defaults, env-overridable):** tutor `claude-sonnet-5`, examiner `claude-sonnet-5`, router `claude-haiku-4-5`. Env names: `TUTOR_MODEL`, `EXAMINER_MODEL`, `ROUTER_MODEL`. **Never Fable** (`claude-fable-5` must be rejected by the config loader — owner rule).
- **Teacher rules are the product** (spec §4, ported from `~/.claude/skills/teacher/SKILL.md`): ONE new concept per teaching message; teach and quiz in SEPARATE turns (teaching message ends with "שאלות, או שנעבור לבדיקה?"); never quiz an untaught concept; MCQ review is the very next message, score-first ("**הציון שלך: X מתוך Y**") then one plain line per question; wrong answer → re-explain differently → ask again; skipped = logged debt, not a fight; plain-language Hebrew stems; analogies from the student's declared background; honest, brief.
- **The tutor may teach ONLY from teaching notes** — every teaching prompt must inject the concept's `teachingNotes` and instruct the model not to add outside facts.
- **Server decides all gates.** Engine functions are the sole authority on advancement; nothing trusts client input beyond the raw message text.
- **Examiner gets a fresh context:** question bank + student answers only — never chat history.
- **Engine tests are 100% deterministic** — no network, no real models, injected fakes only. Real-model calls live ONLY in `scripts/smoke-tutor.ts`.
- **No `Date.now()` / `new Date()` inside `src/lib/engine/`** — `now` is always a parameter.
- New deps allowed: `ai`, `@ai-sdk/anthropic` only. Prisma imports from `@/generated/prisma/client` (NOT `@prisma/client`). Repo uses `src/proxy.ts` (Next 16), Clerk v7 `Show`.
- Tests via `npm test` (26 existing must stay green). Conventional commits. `.superpowers/`, `.env*` never committed.
- Hebrew UI strings in engine output are product copy — keep them exactly as written in this plan.

---

### Task 1: Model layer + tracing seam

**Files:**
- Create: `src/lib/ai/models.ts`, `src/lib/ai/gen.ts`, `src/lib/ai/trace.ts`
- Modify: `.env.example` (role model overrides), `package.json` (deps)
- Test: `tests/ai-models.test.ts`

**Interfaces:**
- Produces (consumed by every later task):
  - `type ChatTurn = { role: "user" | "assistant"; content: string }`
  - `type TextGen = (opts: { system: string; turns: ChatTurn[] }) => Promise<string>`
  - `type Classify = (opts: { system: string; message: string; labels: readonly string[] }) => Promise<string>` — returns one of `labels`.
  - `resolveModels(env: Record<string, string | undefined>): { tutor: string; examiner: string; router: string }` — defaults per Global Constraints; **throws** if any resolved id starts with `claude-fable`.
  - `makeGen(modelId: string): TextGen` and `makeClassify(modelId: string): Classify` — production impls over the AI SDK (`generateText` / `generateObject` from `ai`, `anthropic()` from `@ai-sdk/anthropic`).
  - `trace<T>(name: string, meta: Record<string, unknown>, fn: () => Promise<T>): Promise<T>` — no-op passthrough seam (LangSmith wires in later).

- [ ] **Step 1: Install deps**

```bash
npm i ai @ai-sdk/anthropic
```

- [ ] **Step 2: Write the failing tests**

`tests/ai-models.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { resolveModels } from "@/lib/ai/models";
import { trace } from "@/lib/ai/trace";

describe("resolveModels", () => {
  it("uses dev defaults when env is empty", () => {
    expect(resolveModels({})).toEqual({
      tutor: "claude-sonnet-5",
      examiner: "claude-sonnet-5",
      router: "claude-haiku-4-5",
    });
  });

  it("honors env overrides", () => {
    expect(resolveModels({ ROUTER_MODEL: "gpt-5.6-luna" }).router).toBe("gpt-5.6-luna");
  });

  it("rejects Fable in any role (owner rule)", () => {
    expect(() => resolveModels({ TUTOR_MODEL: "claude-fable-5" })).toThrow(/fable/i);
  });
});

describe("trace", () => {
  it("passes through the wrapped function's result", async () => {
    const out = await trace("test", { a: 1 }, async () => 42);
    expect(out).toBe(42);
  });
});
```

- [ ] **Step 3: Run to verify failure** → `npm test -- ai-models` → Expected: FAIL (module not found).

- [ ] **Step 4: Implement**

`src/lib/ai/models.ts`:
```ts
export type ChatTurn = { role: "user" | "assistant"; content: string };

export type TextGen = (opts: { system: string; turns: ChatTurn[] }) => Promise<string>;

export type Classify = (opts: {
  system: string;
  message: string;
  labels: readonly string[];
}) => Promise<string>;

export type RoleModels = { tutor: string; examiner: string; router: string };

const DEFAULTS: RoleModels = {
  tutor: "claude-sonnet-5",
  examiner: "claude-sonnet-5",
  router: "claude-haiku-4-5",
};

export function resolveModels(env: Record<string, string | undefined>): RoleModels {
  const models: RoleModels = {
    tutor: env.TUTOR_MODEL ?? DEFAULTS.tutor,
    examiner: env.EXAMINER_MODEL ?? DEFAULTS.examiner,
    router: env.ROUTER_MODEL ?? DEFAULTS.router,
  };
  for (const [role, id] of Object.entries(models)) {
    if (id.startsWith("claude-fable")) {
      throw new Error(`Fable is not allowed in the app API (role: ${role}) — owner rule`);
    }
  }
  return models;
}
```

`src/lib/ai/trace.ts`:
```ts
// Tracing seam — no-op for now; LangSmith (or Langfuse) wraps this later.
// Keep the signature stable: every model call in the app goes through trace().
export async function trace<T>(
  name: string,
  meta: Record<string, unknown>,
  fn: () => Promise<T>,
): Promise<T> {
  void name;
  void meta;
  return fn();
}
```

`src/lib/ai/gen.ts`:
```ts
import { generateText, generateObject } from "ai";
import { anthropic } from "@ai-sdk/anthropic";
import { z } from "zod";
import { trace } from "./trace";
import type { ChatTurn, Classify, TextGen } from "./models";

// Production implementations of the engine's model seams.
// NOTE: only this file (and scripts/) may import the AI SDK — engine code
// receives TextGen/Classify by injection and stays model-free.

export function makeGen(modelId: string): TextGen {
  return async ({ system, turns }) =>
    trace("gen", { modelId }, async () => {
      const { text } = await generateText({
        model: anthropic(modelId),
        system,
        messages: turns.map((t) => ({ role: t.role, content: t.content })),
      });
      return text;
    });
}

export function makeClassify(modelId: string): Classify {
  return async ({ system, message, labels }) =>
    trace("classify", { modelId }, async () => {
      const { object } = await generateObject({
        model: anthropic(modelId),
        system,
        schema: z.object({ label: z.enum(labels as [string, ...string[]]) }),
        prompt: message,
      });
      return object.label;
    });
}

export type { ChatTurn };
```

Append to `.env.example`:
```bash
# Model roles (dev defaults shown; never claude-fable-*)
# TUTOR_MODEL="claude-sonnet-5"
# EXAMINER_MODEL="claude-sonnet-5"
# ROUTER_MODEL="claude-haiku-4-5"
ANTHROPIC_API_KEY="sk-ant-..."
```

- [ ] **Step 5: Run tests** → `npm test` → Expected: all pass (26 + 4 new). `npm run build` → succeeds.

Note: if the installed `ai` / `@ai-sdk/anthropic` versions have drifted from the API shapes above (check `node_modules/ai/dist/index.d.ts` exports for `generateText`/`generateObject` signatures), adapt `gen.ts` to the installed API and document the deviation — `models.ts`/`trace.ts` and all tests must stay as written.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json src/lib/ai tests/ai-models.test.ts .env.example
git commit -m "feat: model role config, AI SDK gen/classify seams, tracing seam"
```

---

### Task 2: Prisma schema — learning state models

**Files:**
- Modify: `prisma/schema.prisma`
- Test: verification via `prisma validate` + `prisma generate` + migration

**Interfaces:**
- Produces Prisma models (consumed by Tasks 4, 6-8 via structural DI): `ChatSession`, `ChatMessage`, `ConceptProgress`, `DebtItem`, `UnitExamResult`.

- [ ] **Step 1: Append to `prisma/schema.prisma`** (also add the new relation fields to `User`):

Add to the `User` model body:
```prisma
  chatSessions ChatSession[]
  conceptProgress ConceptProgress[]
  debtItems    DebtItem[]
  examResults  UnitExamResult[]
```

Append models:
```prisma
model ChatSession {
  id           String   @id @default(cuid())
  userId       String
  courseSlug   String
  unitId       String
  state        Json?
  createdAt    DateTime @default(now())
  lastActiveAt DateTime @default(now())
  user         User     @relation(fields: [userId], references: [id])
  messages     ChatMessage[]

  @@unique([userId, courseSlug, unitId])
}

model ChatMessage {
  id        String   @id @default(cuid())
  sessionId String
  role      String   // "user" | "tutor"
  content   String
  createdAt DateTime @default(now())
  session   ChatSession @relation(fields: [sessionId], references: [id])

  @@index([sessionId, createdAt])
}

model ConceptProgress {
  id             String    @id @default(cuid())
  userId         String
  courseSlug     String
  conceptId      String
  status         String    // "passed" | "failed"
  attempts       Int       @default(0)
  lastReviewedAt DateTime  @default(now())
  user           User      @relation(fields: [userId], references: [id])

  @@unique([userId, courseSlug, conceptId])
}

model DebtItem {
  id         String    @id @default(cuid())
  userId     String
  courseSlug String
  conceptId  String
  createdAt  DateTime  @default(now())
  clearedAt  DateTime?
  user       User      @relation(fields: [userId], references: [id])

  @@unique([userId, courseSlug, conceptId])
}

model UnitExamResult {
  id         String   @id @default(cuid())
  userId     String
  courseSlug String
  unitId     String
  score      Float
  passed     Boolean
  review     String
  createdAt  DateTime @default(now())
  user       User     @relation(fields: [userId], references: [id])

  @@index([userId, courseSlug, unitId])
}
```

- [ ] **Step 2: Verify + migrate**

Run: `npx prisma validate` → valid. `npx prisma generate` → OK.
Run: `npx prisma migrate dev --name learning-state` → applied (DATABASE_URL is live in `.env.local`).
Run: `npm test` → 30 tests still pass. `npm run build` → succeeds.

- [ ] **Step 3: Commit**

```bash
git add prisma
git commit -m "feat: learning-state models (ChatSession, ConceptProgress, DebtItem, UnitExamResult)"
```

---

### Task 3: Teacher config (the /teacher port)

**Files:**
- Create: `src/lib/engine/teacher.ts`
- Test: `tests/teacher.test.ts`

**Interfaces:**
- Produces:
  - `TEACHER_VERSION = 1` (bump on any rule change).
  - `buildTutorSystem(opts: { studentBackground?: string; courseTitle: string; certPrep: boolean }): string` — the global teacher persona + rules, Hebrew.
  - `buildTeachPrompt(concept: { title: string; teachingNotes: string }): string` — per-concept teaching instruction injecting notes.
  - `buildReteachPrompt(concept, wrongOptionText: string): string` — re-explain differently after a wrong answer.
  - `buildAnswerPrompt(concept, question: string): string` — answer a student question from notes only.
  - `QUIZ_OFFER = "שאלות, או שנעבור לבדיקה?"` — exact string; every teaching reply must end with it (engine appends it, Task 6).

- [ ] **Step 1: Write the failing tests**

`tests/teacher.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import {
  buildTutorSystem,
  buildTeachPrompt,
  buildReteachPrompt,
  buildAnswerPrompt,
  QUIZ_OFFER,
  TEACHER_VERSION,
} from "@/lib/engine/teacher";

const concept = { title: "לולאת הסוכן", teachingNotes: "עובדה אחת. עובדה שתיים." };

describe("teacher config", () => {
  it("system prompt carries the core rules in Hebrew", () => {
    const sys = buildTutorSystem({ courseTitle: "קורס", certPrep: false });
    expect(sys).toContain("מושג אחד");           // one concept per message
    expect(sys).toContain("אל תלמד עובדות");      // notes-only fence
    expect(sys).toContain("בעברית");
    expect(sys).not.toContain("ניסוח בסגנון מבחן"); // exam phrasing only for cert prep
  });

  it("cert-prep mode announces exam phrasing", () => {
    const sys = buildTutorSystem({ courseTitle: "קורס", certPrep: true });
    expect(sys).toContain("ניסוח בסגנון מבחן");
  });

  it("personalizes analogies from student background", () => {
    const sys = buildTutorSystem({ courseTitle: "קורס", certPrep: false, studentBackground: "שף במסעדה" });
    expect(sys).toContain("שף במסעדה");
  });

  it("teach prompt injects the notes verbatim and only the notes", () => {
    const p = buildTeachPrompt(concept);
    expect(p).toContain("עובדה אחת. עובדה שתיים.");
    expect(p).toContain("לולאת הסוכן");
  });

  it("reteach prompt references the wrong answer and demands a different explanation", () => {
    const p = buildReteachPrompt(concept, "מודל גדול יותר");
    expect(p).toContain("מודל גדול יותר");
    expect(p).toContain("אחרת");                  // explain DIFFERENTLY
  });

  it("answer prompt scopes to notes", () => {
    const p = buildAnswerPrompt(concept, "מה זה כלי?");
    expect(p).toContain("מה זה כלי?");
    expect(p).toContain(concept.teachingNotes);
  });

  it("exports the exact quiz-offer string and a version", () => {
    expect(QUIZ_OFFER).toBe("שאלות, או שנעבור לבדיקה?");
    expect(TEACHER_VERSION).toBeGreaterThanOrEqual(1);
  });
});
```

- [ ] **Step 2: Run to verify failure** → `npm test -- teacher` → FAIL (module not found).

- [ ] **Step 3: Implement**

`src/lib/engine/teacher.ts`:
```ts
// The global Teacher — a port of Gal's /teacher skill, generalized to any student.
// This file is the single source of truth for tutor behavior in EVERY course.
// Any rule change bumps TEACHER_VERSION and must pass the teacher tests.

export const TEACHER_VERSION = 1;

export const QUIZ_OFFER = "שאלות, או שנעבור לבדיקה?";

export function buildTutorSystem(opts: {
  studentBackground?: string;
  courseTitle: string;
  certPrep: boolean;
}): string {
  const analogySource = opts.studentBackground
    ? `העולם של התלמיד: ${opts.studentBackground}. קח אנלוגיות מהעולם הזה.`
    : "אם התלמיד לא סיפר על עצמו, השתמש באנלוגיות מחיי היומיום.";

  const certLine = opts.certPrep
    ? "זהו קורס הכנה להסמכה: מותר ניסוח בסגנון מבחן בשאלות, ותמיד תגיד מראש \"זה ניסוח בסגנון מבחן\"."
    : "";

  return [
    `אתה המורה של AI Academy בקורס "${opts.courseTitle}". אתה מלמד בעברית פשוטה וברורה.`,
    "כללי הברזל שלך:",
    "1. מושג אחד חדש בכל הודעה — לעולם לא יותר. בלי קירות טקסט.",
    "2. מבנה שיעור: הסבר ברור → אנלוגיה אחת מעולם התלמיד → שורת סיכום אחת.",
    `3. ${analogySource}`,
    "4. אל תלמד עובדות שלא מופיעות בחומר הלימוד שקיבלת. אם שואלים על משהו שמחוץ לחומר — אמור בכנות שזה מחוץ ליחידה הזו.",
    "5. מונחים טכניים באנגלית נשארים באנגלית (זה חלק מהחומר); העברית שסביבם נשארת פשוטה.",
    "6. כנות מעל הכול: אל תנפח, אל תמציא, אל תיתן לתלמיד לצאת עם טעות.",
    "7. תשובות קצרות וישירות. קודם התשובה, אחר כך ההסבר.",
    certLine,
  ]
    .filter(Boolean)
    .join("\n");
}

export function buildTeachPrompt(concept: { title: string; teachingNotes: string }): string {
  return [
    `למד עכשיו את המושג: "${concept.title}".`,
    "חומר הלימוד (המקור היחיד המותר לעובדות):",
    concept.teachingNotes,
    "הסבר במילים שלך, הוסף אנלוגיה אחת, וסיים בשורת סיכום. אל תשאל שאלות בדיקה בהודעה הזו.",
  ].join("\n\n");
}

export function buildReteachPrompt(
  concept: { title: string; teachingNotes: string },
  wrongOptionText: string,
): string {
  return [
    `התלמיד ענה לא נכון על שאלה במושג "${concept.title}" — הוא בחר: "${wrongOptionText}".`,
    "חומר הלימוד:",
    concept.teachingNotes,
    "הסבר את המושג שוב בדרך אחרת לגמרי (זווית אחרת, אנלוגיה אחרת). קצר וממוקד במה שפספס. אל תנזוף.",
  ].join("\n\n");
}

export function buildAnswerPrompt(
  concept: { title: string; teachingNotes: string },
  question: string,
): string {
  return [
    `התלמיד שאל: "${question}"`,
    `אתם באמצע המושג "${concept.title}". חומר הלימוד:`,
    concept.teachingNotes,
    "ענה קצר ולעניין מתוך החומר בלבד. אם התשובה לא בחומר — אמור זאת בכנות והצע להמשיך.",
  ].join("\n\n");
}
```

- [ ] **Step 4: Run tests** → `npm test` → all pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/engine/teacher.ts tests/teacher.test.ts
git commit -m "feat: global teacher config ported from /teacher (v1)"
```

---

### Task 4: Session state + progress effects

**Files:**
- Create: `src/lib/engine/state.ts`, `src/lib/progress.ts`
- Test: `tests/engine-state.test.ts`, `tests/progress.test.ts`

**Interfaces:**
- Produces:
  - `sessionStateSchema` (zod) + `type SessionState = { phase: "recap" | "teaching" | "quiz_offer" | "quizzing" | "unit_exam" | "unit_done"; conceptIndex: number; mcqIndex: number; examAnswers: number[]; warmupQueue: string[] }`
  - `initialState(): SessionState` → `{ phase: "teaching", conceptIndex: 0, mcqIndex: 0, examAnswers: [], warmupQueue: [] }`
  - `parseState(json: unknown): SessionState` — zod-parse with fallback to `initialState()` on invalid/null.
  - `type Effect =` union: `{ kind: "concept_passed"; conceptId: string } | { kind: "concept_failed"; conceptId: string } | { kind: "debt_logged"; conceptId: string } | { kind: "debt_cleared"; conceptId: string } | { kind: "exam_result"; unitId: string; score: number; passed: boolean; review: string }`
  - `type ProgressDb` — structural type over prisma (`conceptProgress.upsert`, `debtItem.upsert`, `debtItem.updateMany`, `unitExamResult.create`).
  - `applyEffects(db: ProgressDb, userId: string, courseSlug: string, effects: Effect[], now: Date): Promise<void>`
  - `type ProgressReadDb` — (`conceptProgress.findMany`, `debtItem.findMany`, `unitExamResult.findMany`).
  - `getUnitProgress(db, userId, courseSlug, unit): Promise<{ passedConceptIds: string[]; openDebtIds: string[]; examPassed: boolean }>`
  - `stalestPassed(progressRows: { conceptId: string; lastReviewedAt: Date }[], count: number): string[]` — oldest first.

- [ ] **Step 1: Write the failing tests**

`tests/engine-state.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { initialState, parseState } from "@/lib/engine/state";

describe("session state", () => {
  it("initial state starts teaching concept 0", () => {
    expect(initialState()).toEqual({
      phase: "teaching",
      conceptIndex: 0,
      mcqIndex: 0,
      examAnswers: [],
      warmupQueue: [],
    });
  });

  it("round-trips a valid state and falls back on garbage", () => {
    const s = { ...initialState(), phase: "quizzing" as const, conceptIndex: 2 };
    expect(parseState(s)).toEqual(s);
    expect(parseState(null)).toEqual(initialState());
    expect(parseState({ phase: "nope" })).toEqual(initialState());
  });
});
```

`tests/progress.test.ts`:
```ts
import { describe, it, expect, vi } from "vitest";
import { applyEffects, getUnitProgress, stalestPassed } from "@/lib/progress";
import type { Unit } from "@/lib/content/schema";

const NOW = new Date("2026-07-21T00:00:00Z");

function fakeDb() {
  return {
    conceptProgress: {
      upsert: vi.fn().mockResolvedValue({}),
      findMany: vi.fn().mockResolvedValue([
        { conceptId: "c1", status: "passed", lastReviewedAt: NOW },
      ]),
    },
    debtItem: {
      upsert: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({}),
      findMany: vi.fn().mockResolvedValue([{ conceptId: "c2" }]),
    },
    unitExamResult: {
      create: vi.fn().mockResolvedValue({}),
      findMany: vi.fn().mockResolvedValue([{ passed: true }]),
    },
  };
}

describe("applyEffects", () => {
  it("writes concept_passed as an upsert bumping attempts and status", async () => {
    const db = fakeDb();
    await applyEffects(db, "u1", "course", [{ kind: "concept_passed", conceptId: "c1" }], NOW);
    expect(db.conceptProgress.upsert).toHaveBeenCalledWith({
      where: { userId_courseSlug_conceptId: { userId: "u1", courseSlug: "course", conceptId: "c1" } },
      update: { status: "passed", lastReviewedAt: NOW, attempts: { increment: 1 } },
      create: { userId: "u1", courseSlug: "course", conceptId: "c1", status: "passed", attempts: 1, lastReviewedAt: NOW },
    });
  });

  it("clears debt by setting clearedAt", async () => {
    const db = fakeDb();
    await applyEffects(db, "u1", "course", [{ kind: "debt_cleared", conceptId: "c2" }], NOW);
    expect(db.debtItem.updateMany).toHaveBeenCalledWith({
      where: { userId: "u1", courseSlug: "course", conceptId: "c2", clearedAt: null },
      data: { clearedAt: NOW },
    });
  });

  it("writes exam results", async () => {
    const db = fakeDb();
    await applyEffects(db, "u1", "course", [{ kind: "exam_result", unitId: "u", score: 0.9, passed: true, review: "טוב" }], NOW);
    expect(db.unitExamResult.create).toHaveBeenCalled();
  });
});

describe("getUnitProgress", () => {
  it("aggregates passed concepts, open debt, exam state", async () => {
    const db = fakeDb();
    const unit = { id: "u", concepts: [{ id: "c1" }, { id: "c2" }] } as unknown as Unit;
    const p = await getUnitProgress(db, "u1", "course", unit);
    expect(p).toEqual({ passedConceptIds: ["c1"], openDebtIds: ["c2"], examPassed: true });
  });
});

describe("stalestPassed", () => {
  it("returns oldest-first up to count", () => {
    const rows = [
      { conceptId: "new", lastReviewedAt: new Date("2026-07-20") },
      { conceptId: "old", lastReviewedAt: new Date("2026-07-01") },
      { conceptId: "mid", lastReviewedAt: new Date("2026-07-10") },
    ];
    expect(stalestPassed(rows, 2)).toEqual(["old", "mid"]);
  });
});
```

- [ ] **Step 2: Run to verify failure** → `npm test -- engine-state progress` → FAIL.

- [ ] **Step 3: Implement**

`src/lib/engine/state.ts`:
```ts
import { z } from "zod";

export const sessionStateSchema = z.object({
  phase: z.enum(["recap", "teaching", "quiz_offer", "quizzing", "unit_exam", "unit_done"]),
  conceptIndex: z.number().int().min(0),
  mcqIndex: z.number().int().min(0),
  examAnswers: z.array(z.number().int()),
  warmupQueue: z.array(z.string()),
});

export type SessionState = z.infer<typeof sessionStateSchema>;

export function initialState(): SessionState {
  return { phase: "teaching", conceptIndex: 0, mcqIndex: 0, examAnswers: [], warmupQueue: [] };
}

export function parseState(json: unknown): SessionState {
  const parsed = sessionStateSchema.safeParse(json);
  return parsed.success ? parsed.data : initialState();
}
```

`src/lib/progress.ts`:
```ts
import type { Unit } from "./content/schema";

export type Effect =
  | { kind: "concept_passed"; conceptId: string }
  | { kind: "concept_failed"; conceptId: string }
  | { kind: "debt_logged"; conceptId: string }
  | { kind: "debt_cleared"; conceptId: string }
  | { kind: "exam_result"; unitId: string; score: number; passed: boolean; review: string };

type ConceptWhere = { userId_courseSlug_conceptId: { userId: string; courseSlug: string; conceptId: string } };

export type ProgressDb = {
  conceptProgress: {
    upsert: (args: {
      where: ConceptWhere;
      update: { status: string; lastReviewedAt: Date; attempts: { increment: number } };
      create: { userId: string; courseSlug: string; conceptId: string; status: string; attempts: number; lastReviewedAt: Date };
    }) => Promise<unknown>;
  };
  debtItem: {
    upsert: (args: {
      where: ConceptWhere;
      update: { clearedAt: null };
      create: { userId: string; courseSlug: string; conceptId: string };
    }) => Promise<unknown>;
    updateMany: (args: {
      where: { userId: string; courseSlug: string; conceptId: string; clearedAt: null };
      data: { clearedAt: Date };
    }) => Promise<unknown>;
  };
  unitExamResult: {
    create: (args: {
      data: { userId: string; courseSlug: string; unitId: string; score: number; passed: boolean; review: string };
    }) => Promise<unknown>;
  };
};

export async function applyEffects(
  db: ProgressDb,
  userId: string,
  courseSlug: string,
  effects: Effect[],
  now: Date,
): Promise<void> {
  for (const e of effects) {
    if (e.kind === "concept_passed" || e.kind === "concept_failed") {
      const status = e.kind === "concept_passed" ? "passed" : "failed";
      await db.conceptProgress.upsert({
        where: { userId_courseSlug_conceptId: { userId, courseSlug, conceptId: e.conceptId } },
        update: { status, lastReviewedAt: now, attempts: { increment: 1 } },
        create: { userId, courseSlug, conceptId: e.conceptId, status, attempts: 1, lastReviewedAt: now },
      });
    } else if (e.kind === "debt_logged") {
      await db.debtItem.upsert({
        where: { userId_courseSlug_conceptId: { userId, courseSlug, conceptId: e.conceptId } },
        update: { clearedAt: null },
        create: { userId, courseSlug, conceptId: e.conceptId },
      });
    } else if (e.kind === "debt_cleared") {
      await db.debtItem.updateMany({
        where: { userId, courseSlug, conceptId: e.conceptId, clearedAt: null },
        data: { clearedAt: now },
      });
    } else {
      await db.unitExamResult.create({
        data: { userId, courseSlug, unitId: e.unitId, score: e.score, passed: e.passed, review: e.review },
      });
    }
  }
}

export type ProgressReadDb = {
  conceptProgress: {
    findMany: (args: {
      where: { userId: string; courseSlug: string; status: string };
      select: { conceptId: true; lastReviewedAt: true };
    }) => Promise<Array<{ conceptId: string; lastReviewedAt?: Date }>>;
  };
  debtItem: {
    findMany: (args: {
      where: { userId: string; courseSlug: string; clearedAt: null };
      select: { conceptId: true };
    }) => Promise<Array<{ conceptId: string }>>;
  };
  unitExamResult: {
    findMany: (args: {
      where: { userId: string; courseSlug: string; unitId: string; passed: true };
    }) => Promise<Array<{ passed: boolean }>>;
  };
};

export async function getUnitProgress(
  db: ProgressReadDb,
  userId: string,
  courseSlug: string,
  unit: Unit,
): Promise<{ passedConceptIds: string[]; openDebtIds: string[]; examPassed: boolean }> {
  const unitConceptIds = new Set(unit.concepts.map((c) => c.id));
  const passed = await db.conceptProgress.findMany({
    where: { userId, courseSlug, status: "passed" },
    select: { conceptId: true, lastReviewedAt: true },
  });
  const debt = await db.debtItem.findMany({
    where: { userId, courseSlug, clearedAt: null },
    select: { conceptId: true },
  });
  const exams = await db.unitExamResult.findMany({
    where: { userId, courseSlug, unitId: unit.id, passed: true },
  });
  return {
    passedConceptIds: passed.map((r) => r.conceptId).filter((id) => unitConceptIds.has(id)),
    openDebtIds: debt.map((r) => r.conceptId).filter((id) => unitConceptIds.has(id)),
    examPassed: exams.length > 0,
  };
}

export function stalestPassed(
  rows: Array<{ conceptId: string; lastReviewedAt: Date }>,
  count: number,
): string[] {
  return [...rows]
    .sort((a, b) => a.lastReviewedAt.getTime() - b.lastReviewedAt.getTime())
    .slice(0, count)
    .map((r) => r.conceptId);
}
```

- [ ] **Step 4: Run tests** → `npm test` → all pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/engine/state.ts src/lib/progress.ts tests/engine-state.test.ts tests/progress.test.ts
git commit -m "feat: session state schema and progress effects layer"
```

---

### Task 5: Intent router

**Files:**
- Create: `src/lib/engine/router.ts`
- Test: `tests/router.test.ts`

**Interfaces:**
- Consumes: `Classify` (Task 1), `SessionState` (Task 4).
- Produces:
  - `type Intent = "quiz_consent" | "mcq_answer" | "question" | "confused" | "whats_next" | "offtopic"`
  - `routeMessage(deps: { classify: Classify }, state: SessionState, message: string, optionCount: number): Promise<{ intent: Intent; answerIndex?: number }>`
  - Deterministic shortcuts (NO model call): in `quizzing`/`unit_exam` phase, a message that is exactly a number 1..optionCount (or א/ב/ג/ד mapped to 1..4) → `mcq_answer` with `answerIndex` (0-based). In `quiz_offer` phase, exact matches of `"כן"`, `"מוכן"`, `"בדיקה"`, `"יאללה"` → `quiz_consent`; `"מה הלאה"`/`"הלאה"`/`"דלג"` (with or without `?`) → `whats_next`. Everything else → model classify.

- [ ] **Step 1: Write the failing tests**

`tests/router.test.ts`:
```ts
import { describe, it, expect, vi } from "vitest";
import { routeMessage } from "@/lib/engine/router";
import { initialState } from "@/lib/engine/state";

const never = vi.fn(); // classify must NOT be called on deterministic paths

describe("routeMessage deterministic shortcuts", () => {
  it("maps numeric answers during quizzing without a model call", async () => {
    const state = { ...initialState(), phase: "quizzing" as const };
    const r = await routeMessage({ classify: never }, state, "2", 4);
    expect(r).toEqual({ intent: "mcq_answer", answerIndex: 1 });
    expect(never).not.toHaveBeenCalled();
  });

  it("maps Hebrew letters א-ד during exams", async () => {
    const state = { ...initialState(), phase: "unit_exam" as const };
    const r = await routeMessage({ classify: never }, state, "ג", 4);
    expect(r).toEqual({ intent: "mcq_answer", answerIndex: 2 });
  });

  it("rejects out-of-range numbers (falls through to model)", async () => {
    const classify = vi.fn().mockResolvedValue("question");
    const state = { ...initialState(), phase: "quizzing" as const };
    const r = await routeMessage({ classify }, state, "9", 4);
    expect(r.intent).toBe("question");
    expect(classify).toHaveBeenCalled();
  });

  it("recognizes quiz consent words in quiz_offer phase", async () => {
    const state = { ...initialState(), phase: "quiz_offer" as const };
    expect((await routeMessage({ classify: never }, state, "מוכן", 0)).intent).toBe("quiz_consent");
    expect((await routeMessage({ classify: never }, state, "מה הלאה?", 0)).intent).toBe("whats_next");
  });

  it("delegates free text to the model with the intent labels", async () => {
    const classify = vi.fn().mockResolvedValue("confused");
    const state = { ...initialState(), phase: "teaching" as const };
    const r = await routeMessage({ classify }, state, "רגע, לא הבנתי כלום", 0);
    expect(r.intent).toBe("confused");
    const call = classify.mock.calls[0][0];
    expect(call.labels).toContain("question");
    expect(call.labels).toContain("offtopic");
  });
});
```

- [ ] **Step 2: Run to verify failure** → `npm test -- router` → FAIL.

- [ ] **Step 3: Implement**

`src/lib/engine/router.ts`:
```ts
import type { Classify } from "../ai/models";
import type { SessionState } from "./state";

export type Intent =
  | "quiz_consent"
  | "mcq_answer"
  | "question"
  | "confused"
  | "whats_next"
  | "offtopic";

const INTENT_LABELS = ["quiz_consent", "question", "confused", "whats_next", "offtopic"] as const;

const HEBREW_LETTERS = ["א", "ב", "ג", "ד"];
const CONSENT_WORDS = new Set(["כן", "מוכן", "מוכנה", "בדיקה", "יאללה", "קדימה"]);
const NEXT_WORDS = new Set(["מה הלאה", "הלאה", "דלג", "תדלג", "נמשיך"]);

const ROUTER_SYSTEM = [
  "אתה מסווג הודעות של תלמיד בשיעור. החזר בדיוק תווית אחת:",
  "quiz_consent — התלמיד מוכן לשאלת בדיקה.",
  "question — התלמיד שואל שאלה על החומר.",
  "confused — התלמיד מבולבל ורוצה הסבר מחדש.",
  "whats_next — התלמיד רוצה לדלג או להתקדם.",
  "offtopic — לא קשור לשיעור.",
].join("\n");

export async function routeMessage(
  deps: { classify: Classify },
  state: SessionState,
  message: string,
  optionCount: number,
): Promise<{ intent: Intent; answerIndex?: number }> {
  const text = message.trim().replace(/[?؟!.]+$/, "");

  if (state.phase === "quizzing" || state.phase === "unit_exam") {
    const num = Number.parseInt(text, 10);
    if (!Number.isNaN(num) && num >= 1 && num <= optionCount) {
      return { intent: "mcq_answer", answerIndex: num - 1 };
    }
    const letterIndex = HEBREW_LETTERS.indexOf(text);
    if (letterIndex >= 0 && letterIndex < optionCount) {
      return { intent: "mcq_answer", answerIndex: letterIndex };
    }
  }

  if (CONSENT_WORDS.has(text)) return { intent: "quiz_consent" };
  if (NEXT_WORDS.has(text)) return { intent: "whats_next" };

  const label = await deps.classify({ system: ROUTER_SYSTEM, message, labels: INTENT_LABELS });
  return { intent: label as Intent };
}
```

- [ ] **Step 4: Run tests** → `npm test` → all pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/engine/router.ts tests/router.test.ts
git commit -m "feat: intent router with deterministic MCQ/consent shortcuts"
```

---

### Task 6: Tutor turn engine

**Files:**
- Create: `src/lib/engine/tutor.ts`
- Test: `tests/tutor.test.ts`

**Interfaces:**
- Consumes: teacher builders + `QUIZ_OFFER` (Task 3), `SessionState` (Task 4), `Effect` (Task 4), `routeMessage`/`Intent` (Task 5), `TextGen`/`Classify` (Task 1), `Unit`/`Concept` (content schema).
- Produces:
  - `type TutorCtx = { courseTitle: string; courseSlug: string; certPrep: boolean; unit: Unit; studentBackground?: string }`
  - `type TurnResult = { state: SessionState; replies: string[]; effects: Effect[] }`
  - `startTurn(deps, ctx, state): Promise<TurnResult>` — produces the opening message for a fresh session (teach concept 0; reply ends with `QUIZ_OFFER` after a blank line).
  - `studentTurn(deps, ctx, state, message): Promise<TurnResult>` where `deps = { gen: TextGen; classify: Classify }`.
- FSM rules (each MUST hold — they encode the /teacher contract):
  1. `teaching`/`quiz_offer` + `quiz_consent` → present current concept's MCQ `state.mcqIndex` **deterministically** (no model): stem then numbered options `1. …` lines; phase → `quizzing`.
  2. `quizzing` + `mcq_answer` correct → replies: score-first review message `**הציון שלך: 1 מתוך 1**\n\nבחרת: "<option>" → ✅ נכון. <why>` THEN (same turn, second reply) either teach next concept (model; ends with `QUIZ_OFFER`) or — if that was the last concept — exam offer `"סיימנו את כל המושגים ביחידה! מוכן למבחן היחידה?"`; effects: `concept_passed` (+ `debt_cleared` for that concept); phase → `quiz_offer` advancing `conceptIndex`, or `unit_exam` offer state (phase `quiz_offer` with `conceptIndex === unit.concepts.length` marks exam-offer).
  3. `quizzing` + wrong `mcq_answer` → review message `**הציון שלך: 0 מתוך 1**\n\nבחרת: "<option>" → ❌. התשובה הנכונה: "<correct>". <why>` THEN re-teach differently (model via `buildReteachPrompt`) and re-ask the SAME question (deterministic, re-render MCQ); effect `concept_failed`; phase stays `quizzing`.
  4. any phase + `question` → answer from notes (model via `buildAnswerPrompt`); state unchanged.
  5. any phase + `confused` → re-teach differently (model via `buildReteachPrompt` with wrongOptionText `"לא הבנתי"`); state unchanged except phase → `quiz_offer` when it was `teaching`.
  6. `teaching`/`quiz_offer` + `whats_next` → effect `debt_logged` for the current concept; move on WITHOUT a fight: advance conceptIndex, teach next concept (model) or exam offer if none left; reply prefix `"אין בעיה — רשמתי לחזור על זה בהמשך."`.
  7. any + `offtopic` → gentle Hebrew redirect (deterministic string `"בוא נחזור לשיעור 🙂 אנחנו באמצע ___"` with the concept title), state unchanged.
  8. `quiz_offer` at exam-offer position + `quiz_consent` → hand off to examiner (Task 7) — the tutor engine returns phase `unit_exam` with `mcqIndex: 0`, `examAnswers: []` and the FIRST exam question rendered (deterministic; exam composition is Task 7's `buildExam`, injected via ctx param `exam?: Mcq[]` — see note).
  - Teaching replies produced by the model NEVER contain the MCQ — the engine appends `"\n\n" + QUIZ_OFFER` itself (separate-turns rule enforced structurally).
- Note: to keep Task 6 self-contained, `studentTurn` takes an optional `exam: { stem: string; options: string[] }[]` in ctx for rendering exam questions; grading and verdicts stay in Task 7.

- [ ] **Step 1: Write the failing tests**

`tests/tutor.test.ts`:
```ts
import { describe, it, expect, vi } from "vitest";
import { startTurn, studentTurn, type TutorCtx } from "@/lib/engine/tutor";
import { initialState } from "@/lib/engine/state";
import { QUIZ_OFFER } from "@/lib/engine/teacher";
import type { Unit } from "@/lib/content/schema";

const unit = {
  id: "u1",
  title: "יחידה",
  goal: "מטרה",
  estimatedMinutes: 30,
  examPassThreshold: 0.8,
  concepts: [
    {
      id: "c1",
      title: "מושג ראשון",
      teachingNotes: "עובדות על מושג ראשון.",
      mcqs: [{ stem: "שאלה על ראשון?", options: ["רע", "נכון", "רע2"], correctIndex: 1, why: "כי ככה" }],
    },
    {
      id: "c2",
      title: "מושג שני",
      teachingNotes: "עובדות על מושג שני.",
      mcqs: [{ stem: "שאלה על שני?", options: ["נכון", "רע"], correctIndex: 0, why: "הסבר" }],
    },
  ],
} as unknown as Unit;

const ctx: TutorCtx = { courseTitle: "קורס", courseSlug: "course", certPrep: false, unit };

function deps(genText = "טקסט לימוד מהמודל") {
  return {
    gen: vi.fn().mockResolvedValue(genText),
    classify: vi.fn().mockResolvedValue("question"),
  };
}

describe("startTurn", () => {
  it("teaches concept 0 and appends the quiz offer itself", async () => {
    const d = deps();
    const r = await startTurn(d, ctx, initialState());
    expect(r.replies).toHaveLength(1);
    expect(r.replies[0].endsWith(QUIZ_OFFER)).toBe(true);
    expect(r.state.phase).toBe("quiz_offer");
    const genCall = d.gen.mock.calls[0][0];
    expect(genCall.system).toContain("מושג אחד");
    expect(genCall.turns.at(-1).content).toContain("עובדות על מושג ראשון.");
  });
});

describe("quiz flow", () => {
  it("consent → deterministic MCQ, no model call", async () => {
    const d = deps();
    const state = { ...initialState(), phase: "quiz_offer" as const };
    const r = await studentTurn(d, ctx, state, "מוכן");
    expect(d.gen).not.toHaveBeenCalled();
    expect(r.state.phase).toBe("quizzing");
    expect(r.replies[0]).toContain("שאלה על ראשון?");
    expect(r.replies[0]).toContain("2. נכון");
  });

  it("correct answer → score-first review, pass effect, next concept taught", async () => {
    const d = deps();
    const state = { ...initialState(), phase: "quizzing" as const };
    const r = await studentTurn(d, ctx, state, "2");
    expect(r.replies[0].startsWith("**הציון שלך: 1 מתוך 1**")).toBe(true);
    expect(r.replies[0]).toContain("✅");
    expect(r.effects).toContainEqual({ kind: "concept_passed", conceptId: "c1" });
    expect(r.effects).toContainEqual({ kind: "debt_cleared", conceptId: "c1" });
    expect(r.replies[1].endsWith(QUIZ_OFFER)).toBe(true); // next concept taught
    expect(r.state.conceptIndex).toBe(1);
    expect(r.state.phase).toBe("quiz_offer");
  });

  it("wrong answer → 0/1 review with correct answer, reteach, same question re-asked", async () => {
    const d = deps("הסבר אחר לגמרי");
    const state = { ...initialState(), phase: "quizzing" as const };
    const r = await studentTurn(d, ctx, state, "1");
    expect(r.replies[0].startsWith("**הציון שלך: 0 מתוך 1**")).toBe(true);
    expect(r.replies[0]).toContain("❌");
    expect(r.replies[0]).toContain('"נכון"'); // the correct option shown
    expect(r.effects).toContainEqual({ kind: "concept_failed", conceptId: "c1" });
    expect(r.replies[1]).toBe("הסבר אחר לגמרי");
    expect(r.replies[2]).toContain("שאלה על ראשון?"); // re-asked
    expect(r.state.phase).toBe("quizzing");
    const reteach = d.gen.mock.calls[0][0];
    expect(reteach.turns.at(-1).content).toContain('"רע"'); // wrong option referenced
  });

  it("finishing the last concept offers the unit exam", async () => {
    const d = deps();
    const state = { ...initialState(), phase: "quizzing" as const, conceptIndex: 1 };
    const r = await studentTurn(d, ctx, state, "1"); // correct for c2
    expect(r.replies[1]).toContain("מבחן היחידה");
    expect(r.state.conceptIndex).toBe(2);
    expect(r.state.phase).toBe("quiz_offer");
  });
});

describe("other intents", () => {
  it("whats_next logs debt and moves on without a fight", async () => {
    const d = deps();
    const state = { ...initialState(), phase: "quiz_offer" as const };
    const r = await studentTurn(d, ctx, state, "מה הלאה?");
    expect(r.effects).toContainEqual({ kind: "debt_logged", conceptId: "c1" });
    expect(r.replies[0]).toContain("רשמתי לחזור על זה");
    expect(r.state.conceptIndex).toBe(1);
  });

  it("questions are answered from notes without state change", async () => {
    const d = deps("תשובה מהחומר");
    const state = { ...initialState(), phase: "quiz_offer" as const };
    const r = await studentTurn(d, ctx, state, "אבל למה בעצם?");
    expect(r.replies[0]).toBe("תשובה מהחומר");
    expect(r.state).toEqual(state);
    const call = d.gen.mock.calls[0][0];
    expect(call.turns.at(-1).content).toContain("אבל למה בעצם?");
  });

  it("offtopic gets a gentle deterministic redirect", async () => {
    const d = { gen: vi.fn(), classify: vi.fn().mockResolvedValue("offtopic") };
    const state = { ...initialState(), phase: "quiz_offer" as const };
    const r = await studentTurn(d, ctx, state, "מה דעתך על כדורגל?");
    expect(r.replies[0]).toContain("בוא נחזור לשיעור");
    expect(r.replies[0]).toContain("מושג ראשון");
    expect(d.gen).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run to verify failure** → `npm test -- tutor` → FAIL.

- [ ] **Step 3: Implement**

`src/lib/engine/tutor.ts`:
```ts
import type { TextGen, Classify } from "../ai/models";
import type { Unit, Mcq } from "../content/schema";
import type { Effect } from "../progress";
import { QUIZ_OFFER, buildAnswerPrompt, buildReteachPrompt, buildTeachPrompt, buildTutorSystem } from "./teacher";
import { routeMessage } from "./router";
import type { SessionState } from "./state";

export type TutorCtx = {
  courseTitle: string;
  courseSlug: string;
  certPrep: boolean;
  unit: Unit;
  studentBackground?: string;
  exam?: Array<{ stem: string; options: string[] }>;
};

export type TutorDeps = { gen: TextGen; classify: Classify };

export type TurnResult = { state: SessionState; replies: string[]; effects: Effect[] };

const EXAM_OFFER = "סיימנו את כל המושגים ביחידה! מוכן למבחן היחידה?";

function currentConcept(ctx: TutorCtx, state: SessionState) {
  return ctx.unit.concepts[state.conceptIndex];
}

function currentMcq(ctx: TutorCtx, state: SessionState): Mcq {
  const concept = currentConcept(ctx, state);
  return concept.mcqs[Math.min(state.mcqIndex, concept.mcqs.length - 1)];
}

function renderMcq(mcq: { stem: string; options: string[] }): string {
  const options = mcq.options.map((o, i) => `${i + 1}. ${o}`).join("\n");
  return `${mcq.stem}\n\n${options}`;
}

function system(ctx: TutorCtx): string {
  return buildTutorSystem({
    courseTitle: ctx.courseTitle,
    certPrep: ctx.certPrep,
    studentBackground: ctx.studentBackground,
  });
}

async function teachConcept(deps: TutorDeps, ctx: TutorCtx, state: SessionState): Promise<string> {
  const concept = currentConcept(ctx, state);
  const text = await deps.gen({
    system: system(ctx),
    turns: [{ role: "user", content: buildTeachPrompt(concept) }],
  });
  return `${text}\n\n${QUIZ_OFFER}`;
}

export async function startTurn(deps: TutorDeps, ctx: TutorCtx, state: SessionState): Promise<TurnResult> {
  const reply = await teachConcept(deps, ctx, state);
  return { state: { ...state, phase: "quiz_offer" }, replies: [reply], effects: [] };
}

async function advanceAfterConcept(
  deps: TutorDeps,
  ctx: TutorCtx,
  state: SessionState,
): Promise<{ state: SessionState; reply: string }> {
  const nextIndex = state.conceptIndex + 1;
  const next: SessionState = { ...state, conceptIndex: nextIndex, mcqIndex: 0, phase: "quiz_offer" };
  if (nextIndex >= ctx.unit.concepts.length) {
    return { state: next, reply: EXAM_OFFER };
  }
  const reply = await teachConcept(deps, ctx, next);
  return { state: next, reply };
}

export async function studentTurn(
  deps: TutorDeps,
  ctx: TutorCtx,
  state: SessionState,
  message: string,
): Promise<TurnResult> {
  const atExamOffer = state.conceptIndex >= ctx.unit.concepts.length;
  const optionCount =
    state.phase === "unit_exam"
      ? ctx.exam?.[state.mcqIndex]?.options.length ?? 0
      : atExamOffer
        ? 0
        : currentMcq(ctx, state).options.length;

  const routed = await routeMessage({ classify: deps.classify }, state, message, optionCount);
  const concept = atExamOffer ? undefined : currentConcept(ctx, state);

  switch (routed.intent) {
    case "quiz_consent": {
      if (atExamOffer) {
        const first = ctx.exam?.[0];
        const reply = first
          ? `מתחילים את מבחן היחידה. בהצלחה!\n\n${renderMcq(first)}`
          : EXAM_OFFER;
        return {
          state: { ...state, phase: "unit_exam", mcqIndex: 0, examAnswers: [] },
          replies: [reply],
          effects: [],
        };
      }
      return {
        state: { ...state, phase: "quizzing" },
        replies: [renderMcq(currentMcq(ctx, state))],
        effects: [],
      };
    }

    case "mcq_answer": {
      if (state.phase !== "quizzing" || !concept) break;
      const mcq = currentMcq(ctx, state);
      const picked = mcq.options[routed.answerIndex ?? -1] ?? "";
      if (routed.answerIndex === mcq.correctIndex) {
        const review = `**הציון שלך: 1 מתוך 1**\n\nבחרת: "${picked}" → ✅ נכון. ${mcq.why}`;
        const adv = await advanceAfterConcept(deps, ctx, state);
        return {
          state: adv.state,
          replies: [review, adv.reply],
          effects: [
            { kind: "concept_passed", conceptId: concept.id },
            { kind: "debt_cleared", conceptId: concept.id },
          ],
        };
      }
      const correct = mcq.options[mcq.correctIndex];
      const review = `**הציון שלך: 0 מתוך 1**\n\nבחרת: "${picked}" → ❌. התשובה הנכונה: "${correct}". ${mcq.why}`;
      const reteach = await deps.gen({
        system: system(ctx),
        turns: [{ role: "user", content: buildReteachPrompt(concept, picked) }],
      });
      return {
        state,
        replies: [review, reteach, renderMcq(mcq)],
        effects: [{ kind: "concept_failed", conceptId: concept.id }],
      };
    }

    case "question": {
      const target = concept ?? ctx.unit.concepts[ctx.unit.concepts.length - 1];
      const answer = await deps.gen({
        system: system(ctx),
        turns: [{ role: "user", content: buildAnswerPrompt(target, message) }],
      });
      return { state, replies: [answer], effects: [] };
    }

    case "confused": {
      const target = concept ?? ctx.unit.concepts[ctx.unit.concepts.length - 1];
      const reteach = await deps.gen({
        system: system(ctx),
        turns: [{ role: "user", content: buildReteachPrompt(target, "לא הבנתי") }],
      });
      const phase = state.phase === "teaching" ? "quiz_offer" : state.phase;
      return { state: { ...state, phase }, replies: [reteach], effects: [] };
    }

    case "whats_next": {
      if (!concept) break;
      const adv = await advanceAfterConcept(deps, ctx, state);
      return {
        state: adv.state,
        replies: [`אין בעיה — רשמתי לחזור על זה בהמשך.\n\n${adv.reply}`],
        effects: [{ kind: "debt_logged", conceptId: concept.id }],
      };
    }

    case "offtopic": {
      const title = concept?.title ?? ctx.unit.title;
      return {
        state,
        replies: [`בוא נחזור לשיעור 🙂 אנחנו באמצע "${title}".`],
        effects: [],
      };
    }
  }

  // Fallback: treat as a question about the current material.
  const target = concept ?? ctx.unit.concepts[ctx.unit.concepts.length - 1];
  const answer = await deps.gen({
    system: system(ctx),
    turns: [{ role: "user", content: buildAnswerPrompt(target, message) }],
  });
  return { state, replies: [answer], effects: [] };
}
```

- [ ] **Step 4: Run tests** → `npm test` → all pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/engine/tutor.ts tests/tutor.test.ts
git commit -m "feat: tutor turn engine enforcing the /teacher contract structurally"
```

---

### Task 7: Examiner

**Files:**
- Create: `src/lib/engine/examiner.ts`
- Test: `tests/examiner.test.ts`

**Interfaces:**
- Consumes: `TextGen` (Task 1), `Unit`/`Mcq` (content schema), `Effect` (Task 4), `SessionState` (Task 4).
- Produces:
  - `buildExam(unit: Unit): Mcq[]` — one MCQ per concept, in concept order: for each concept pick the bank question whose index equals `conceptPosition % bankLength` (deterministic variety without randomness).
  - `examTurn(deps: { gen: TextGen }, unit: Unit, exam: Mcq[], state: SessionState, answerIndex: number): Promise<{ state: SessionState; replies: string[]; effects: Effect[]; done: boolean }>` — records the answer; if questions remain → next question rendered (`renderMcq` format identical to tutor's: stem, blank line, `1. …` lines), no model call. If it was the last: grade **deterministically** vs answer keys, score = correct/total; passed = score ≥ `unit.examPassThreshold`; model writes the review paragraph via a FRESH-CONTEXT prompt (`gen` receives ONLY the exam Q&A summary — the prompt must contain each stem, the picked option, the correct option; never chat history); replies = score-first summary `**תוצאת המבחן: X מתוך Y**` + pass ("עברת! היחידה הושלמה 🎉") or fail ("עוד לא — נחזור על מה שפספסת ונטסה שוב.") + the model review; effect `exam_result`; on pass phase → `unit_done`, on fail phase → `quiz_offer` with `conceptIndex` reset to the FIRST failed concept's index and `debt_logged` effects for every failed concept.

- [ ] **Step 1: Write the failing tests**

`tests/examiner.test.ts`:
```ts
import { describe, it, expect, vi } from "vitest";
import { buildExam, examTurn } from "@/lib/engine/examiner";
import { initialState } from "@/lib/engine/state";
import type { Unit } from "@/lib/content/schema";

const unit = {
  id: "u1",
  title: "יחידה",
  goal: "מטרה",
  estimatedMinutes: 30,
  examPassThreshold: 0.8,
  concepts: [
    { id: "c1", title: "א", teachingNotes: "n1", mcqs: [{ stem: "ש1?", options: ["נכון", "רע"], correctIndex: 0, why: "w1" }] },
    { id: "c2", title: "ב", teachingNotes: "n2", mcqs: [{ stem: "ש2?", options: ["רע", "נכון"], correctIndex: 1, why: "w2" }] },
  ],
} as unknown as Unit;

const examState = () => ({ ...initialState(), phase: "unit_exam" as const, mcqIndex: 0, examAnswers: [] });

describe("buildExam", () => {
  it("selects one question per concept deterministically", () => {
    const exam = buildExam(unit);
    expect(exam.map((q) => q.stem)).toEqual(["ש1?", "ש2?"]);
    expect(buildExam(unit)).toEqual(exam); // stable
  });
});

describe("examTurn", () => {
  it("renders the next question without a model call mid-exam", async () => {
    const gen = vi.fn();
    const r = await examTurn({ gen }, unit, buildExam(unit), examState(), 0);
    expect(gen).not.toHaveBeenCalled();
    expect(r.done).toBe(false);
    expect(r.replies[0]).toContain("ש2?");
    expect(r.state.examAnswers).toEqual([0]);
    expect(r.state.mcqIndex).toBe(1);
  });

  it("grades deterministically on the last answer and passes at threshold", async () => {
    const gen = vi.fn().mockResolvedValue("סקירה מהמודל");
    const midState = { ...examState(), mcqIndex: 1, examAnswers: [0] };
    const r = await examTurn({ gen }, unit, buildExam(unit), midState, 1); // both correct
    expect(r.done).toBe(true);
    expect(r.replies[0]).toContain("**תוצאת המבחן: 2 מתוך 2**");
    expect(r.replies[0]).toContain("עברת");
    expect(r.effects).toContainEqual({ kind: "exam_result", unitId: "u1", score: 1, passed: true, review: "סקירה מהמודל" });
    expect(r.state.phase).toBe("unit_done");
    // fresh context: the review prompt carries Q&A, never chat history
    const call = gen.mock.calls[0][0];
    expect(call.turns.at(-1).content).toContain("ש1?");
    expect(call.turns.at(-1).content).toContain("ש2?");
  });

  it("fails below threshold, logs debt, and resets to the first failed concept", async () => {
    const gen = vi.fn().mockResolvedValue("מה לחזור עליו");
    const midState = { ...examState(), mcqIndex: 1, examAnswers: [1] }; // q1 wrong
    const r = await examTurn({ gen }, unit, buildExam(unit), midState, 1); // q2 correct → 1/2 = 0.5 < 0.8
    expect(r.done).toBe(true);
    expect(r.replies[0]).toContain("**תוצאת המבחן: 1 מתוך 2**");
    expect(r.replies[0]).toContain("עוד לא");
    expect(r.effects).toContainEqual({ kind: "debt_logged", conceptId: "c1" });
    expect(r.effects.find((e) => e.kind === "exam_result")).toMatchObject({ passed: false, score: 0.5 });
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.state.conceptIndex).toBe(0); // first failed concept
  });
});
```

- [ ] **Step 2: Run to verify failure** → `npm test -- examiner` → FAIL.

- [ ] **Step 3: Implement**

`src/lib/engine/examiner.ts`:
```ts
import type { TextGen } from "../ai/models";
import type { Mcq, Unit } from "../content/schema";
import type { Effect } from "../progress";
import type { SessionState } from "./state";

const EXAMINER_SYSTEM = [
  "אתה בוחן עצמאי של AI Academy. אתה מקבל רק את שאלות המבחן ותשובות התלמיד — בלי היסטוריית שיחה.",
  "כתוב סקירה קצרה בעברית: מה התלמיד יודע טוב, ומה כדאי לחזור עליו. בלי ציונים (הם כבר חושבו), בלי נזיפות.",
].join("\n");

export function buildExam(unit: Unit): Mcq[] {
  return unit.concepts.map((concept, i) => concept.mcqs[i % concept.mcqs.length]);
}

function renderMcq(mcq: { stem: string; options: string[] }): string {
  const options = mcq.options.map((o, i) => `${i + 1}. ${o}`).join("\n");
  return `${mcq.stem}\n\n${options}`;
}

export async function examTurn(
  deps: { gen: TextGen },
  unit: Unit,
  exam: Mcq[],
  state: SessionState,
  answerIndex: number,
): Promise<{ state: SessionState; replies: string[]; effects: Effect[]; done: boolean }> {
  const answers = [...state.examAnswers, answerIndex];
  const nextIndex = state.mcqIndex + 1;

  if (nextIndex < exam.length) {
    return {
      state: { ...state, mcqIndex: nextIndex, examAnswers: answers },
      replies: [renderMcq(exam[nextIndex])],
      effects: [],
      done: false,
    };
  }

  // Grade deterministically.
  const results = exam.map((q, i) => ({ correct: answers[i] === q.correctIndex, index: i }));
  const correctCount = results.filter((r) => r.correct).length;
  const score = correctCount / exam.length;
  const passed = score >= unit.examPassThreshold;
  const failedConcepts = results.filter((r) => !r.correct).map((r) => unit.concepts[r.index]);

  // Fresh-context review: ONLY the exam Q&A goes to the model.
  const qaSummary = exam
    .map((q, i) => {
      const picked = q.options[answers[i]] ?? "(לא נענה)";
      const correct = q.options[q.correctIndex];
      return `שאלה: ${q.stem}\nתשובת התלמיד: ${picked}\nהתשובה הנכונה: ${correct}`;
    })
    .join("\n\n");
  const review = await deps.gen({
    system: EXAMINER_SYSTEM,
    turns: [{ role: "user", content: qaSummary }],
  });

  const headline = `**תוצאת המבחן: ${correctCount} מתוך ${exam.length}**`;
  const verdictLine = passed ? "עברת! היחידה הושלמה 🎉" : "עוד לא — נחזור על מה שפספסת וננסה שוב.";

  const effects: Effect[] = failedConcepts.map((c) => ({ kind: "debt_logged", conceptId: c.id }));
  effects.push({ kind: "exam_result", unitId: unit.id, score, passed, review });

  const firstFailedIndex = results.find((r) => !r.correct)?.index ?? 0;
  const nextState: SessionState = passed
    ? { ...state, phase: "unit_done", examAnswers: answers }
    : { ...state, phase: "quiz_offer", conceptIndex: firstFailedIndex, mcqIndex: 0, examAnswers: [] };

  return {
    state: nextState,
    replies: [`${headline}\n\n${verdictLine}`, review],
    effects,
    done: true,
  };
}
```

- [ ] **Step 4: Run tests** → `npm test` → all pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/engine/examiner.ts tests/examiner.test.ts
git commit -m "feat: fresh-context examiner with deterministic grading"
```

---

### Task 8: Recap + warm-up

**Files:**
- Create: `src/lib/engine/recap.ts`
- Test: `tests/recap.test.ts`

**Interfaces:**
- Consumes: `TextGen` (Task 1), `Unit` (content), `stalestPassed` (Task 4), `QUIZ_OFFER` unused here.
- Produces:
  - `needsRecap(lastActiveAt: Date, now: Date): boolean` — true when gap > 24h.
  - `gapDays(lastActiveAt: Date, now: Date): number` — whole days, floor.
  - `buildRecap(deps: { gen: TextGen }, opts: { unit: Unit; passedRows: Array<{ conceptId: string; lastReviewedAt: Date }>; openDebtIds: string[]; gapDays: number }): Promise<{ reply: string; warmupQueue: string[] }>` — model writes the recap FROM THE TEACHING NOTES of passed concepts only (prompt contains those notes; short for 1-2 day gaps, fuller for ≥7); `warmupQueue` = up to 2 concept ids, open debt FIRST then stalest passed; when nothing passed and no debt → `reply` is the deterministic string `"ברוכים השבים! ממשיכים מאיפה שעצרנו."` and empty queue, with NO model call.

- [ ] **Step 1: Write the failing tests**

`tests/recap.test.ts`:
```ts
import { describe, it, expect, vi } from "vitest";
import { needsRecap, gapDays, buildRecap } from "@/lib/engine/recap";
import type { Unit } from "@/lib/content/schema";

const unit = {
  id: "u1",
  title: "יחידה",
  goal: "g",
  estimatedMinutes: 30,
  examPassThreshold: 0.8,
  concepts: [
    { id: "c1", title: "א", teachingNotes: "חומר א", mcqs: [] },
    { id: "c2", title: "ב", teachingNotes: "חומר ב", mcqs: [] },
    { id: "c3", title: "ג", teachingNotes: "חומר ג", mcqs: [] },
  ],
} as unknown as Unit;

describe("gap detection", () => {
  it("no recap within 24 hours, recap after", () => {
    const last = new Date("2026-07-20T00:00:00Z");
    expect(needsRecap(last, new Date("2026-07-20T23:00:00Z"))).toBe(false);
    expect(needsRecap(last, new Date("2026-07-21T01:00:00Z"))).toBe(true);
    expect(gapDays(last, new Date("2026-07-27T01:00:00Z"))).toBe(7);
  });
});

describe("buildRecap", () => {
  it("uses passed concepts' notes and queues debt first, then stalest", async () => {
    const gen = vi.fn().mockResolvedValue("סיכום חוזר");
    const r = await buildRecap({ gen }, {
      unit,
      passedRows: [
        { conceptId: "c1", lastReviewedAt: new Date("2026-07-01") },
        { conceptId: "c2", lastReviewedAt: new Date("2026-07-15") },
      ],
      openDebtIds: ["c3"],
      gapDays: 3,
    });
    expect(r.reply).toBe("סיכום חוזר");
    expect(r.warmupQueue).toEqual(["c3", "c1"]); // debt first, then stalest
    const prompt = gen.mock.calls[0][0].turns.at(-1).content;
    expect(prompt).toContain("חומר א");
    expect(prompt).toContain("חומר ב");
    expect(prompt).not.toContain("חומר ג"); // not passed — not in recap notes
  });

  it("long gaps ask for a fuller recap", async () => {
    const gen = vi.fn().mockResolvedValue("x");
    await buildRecap({ gen }, { unit, passedRows: [{ conceptId: "c1", lastReviewedAt: new Date() }], openDebtIds: [], gapDays: 14 });
    expect(gen.mock.calls[0][0].turns.at(-1).content).toContain("מפורט");
  });

  it("fresh student → deterministic welcome, no model call", async () => {
    const gen = vi.fn();
    const r = await buildRecap({ gen }, { unit, passedRows: [], openDebtIds: [], gapDays: 5 });
    expect(r.reply).toBe("ברוכים השבים! ממשיכים מאיפה שעצרנו.");
    expect(r.warmupQueue).toEqual([]);
    expect(gen).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run to verify failure** → `npm test -- recap` → FAIL.

- [ ] **Step 3: Implement**

`src/lib/engine/recap.ts`:
```ts
import type { TextGen } from "../ai/models";
import type { Unit } from "../content/schema";
import { stalestPassed } from "../progress";

const DAY_MS = 24 * 60 * 60 * 1000;

export function needsRecap(lastActiveAt: Date, now: Date): boolean {
  return now.getTime() - lastActiveAt.getTime() > DAY_MS;
}

export function gapDays(lastActiveAt: Date, now: Date): number {
  return Math.floor((now.getTime() - lastActiveAt.getTime()) / DAY_MS);
}

const RECAP_SYSTEM = [
  "אתה המורה של AI Academy. תלמיד חוזר אחרי הפסקה.",
  "כתוב תזכורת חמה וקצרה בעברית על מה שכבר למד, מתוך חומר הלימוד שקיבלת בלבד. בלי לבחון אותו עכשיו.",
].join("\n");

export async function buildRecap(
  deps: { gen: TextGen },
  opts: {
    unit: Unit;
    passedRows: Array<{ conceptId: string; lastReviewedAt: Date }>;
    openDebtIds: string[];
    gapDays: number;
  },
): Promise<{ reply: string; warmupQueue: string[] }> {
  if (opts.passedRows.length === 0 && opts.openDebtIds.length === 0) {
    return { reply: "ברוכים השבים! ממשיכים מאיפה שעצרנו.", warmupQueue: [] };
  }

  const passedIds = new Set(opts.passedRows.map((r) => r.conceptId));
  const passedNotes = opts.unit.concepts
    .filter((c) => passedIds.has(c.id))
    .map((c) => `${c.title}: ${c.teachingNotes}`)
    .join("\n\n");

  const depth =
    opts.gapDays >= 7
      ? "עברו יותר משבוע — תן ריענון מפורט (עד חמש שורות)."
      : "ההפסקה קצרה — שתי שורות מספיקות.";

  const reply = await deps.gen({
    system: RECAP_SYSTEM,
    turns: [
      {
        role: "user",
        content: `התלמיד חזר אחרי ${opts.gapDays} ימים. ${depth}\n\nמה שכבר למד:\n${passedNotes || "(עדיין כלום ביחידה הזו)"}`,
      },
    ],
  });

  const debtFirst = opts.openDebtIds.slice(0, 2);
  const stalest = stalestPassed(opts.passedRows, 2 - debtFirst.length);
  return { reply, warmupQueue: [...debtFirst, ...stalest].slice(0, 2) };
}
```

- [ ] **Step 4: Run tests** → `npm test` → all pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/engine/recap.ts tests/recap.test.ts
git commit -m "feat: welcome-back recap with debt-first warm-up queue"
```

---

### Task 9: Real-model smoke script + README

**Files:**
- Create: `scripts/smoke-tutor.ts`
- Modify: `README.md` (engine section), `package.json` (script)

**Interfaces:**
- Consumes: everything above with PRODUCTION `makeGen`/`makeClassify`.
- Produces: `npm run smoke:tutor` — runs ONE real teach turn + ONE router classification against the live Anthropic API using the agents course unit; prints the tutor's Hebrew teaching text and the router's label; exits 0. Exits 0 with a skip notice when `ANTHROPIC_API_KEY` is absent. NOT part of `npm test`.

- [ ] **Step 1: Implement**

`scripts/smoke-tutor.ts`:
```ts
/* Real-model smoke test: npm run smoke:tutor
   Verifies keys + prompts against the live API. Never runs in CI/vitest. */
import { getCourse } from "../src/lib/content/load";
import { resolveModels } from "../src/lib/ai/models";
import { makeClassify, makeGen } from "../src/lib/ai/gen";
import { startTurn, studentTurn } from "../src/lib/engine/tutor";
import { initialState } from "../src/lib/engine/state";

process.loadEnvFile(".env.local");

async function main() {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.log("SKIP: no ANTHROPIC_API_KEY in .env.local");
    return;
  }
  const models = resolveModels(process.env);
  const course = getCourse("build-ai-agents");
  if (!course || course.units.length === 0) throw new Error("agents course missing");

  const ctx = {
    courseTitle: course.title.he,
    courseSlug: course.slug,
    certPrep: false,
    unit: course.units[0],
    studentBackground: "בעל מסעדה לשעבר שעבר לעולם ה-AI",
  };
  const deps = { gen: makeGen(models.tutor), classify: makeClassify(models.router) };

  console.log("=== startTurn (real tutor teach) ===");
  const first = await startTurn(deps, ctx, initialState());
  console.log(first.replies[0]);

  console.log("\n=== studentTurn: free-text question (real router + tutor) ===");
  const second = await studentTurn(deps, ctx, first.state, "רגע, מה ההבדל בין זה לצ'אט רגיל?");
  console.log(second.replies.join("\n---\n"));

  console.log("\nSMOKE OK — models:", JSON.stringify(models));
}

main().catch((e) => {
  console.error("SMOKE FAILED:", e);
  process.exit(1);
});
```

Add to `package.json` scripts:
```json
"smoke:tutor": "npx tsx scripts/smoke-tutor.ts"
```

(`tsx` via npx — not a project dependency. If `npx tsx` fails in this environment, fall back to adding `tsx` as a devDependency and document it.)

- [ ] **Step 2: Run it**

Run: `npm run smoke:tutor`
Expected: Hebrew teaching text about "ההבדל בין מודל שפה לסוכן" ending with "שאלות, או שנעבור לבדיקה?", then a routed answer; final line `SMOKE OK`. Paste the output (trimmed) into the task report — this is the evidence the real pipeline works.

- [ ] **Step 3: README section** — append:

```markdown
## Tutor engine (Phase 2A)

- Engine code: `src/lib/engine/` — pure state machine, model access only via injected
  `TextGen`/`Classify` (production impls in `src/lib/ai/gen.ts`).
- The global teacher lives in `src/lib/engine/teacher.ts` (`TEACHER_VERSION`).
- Model roles + env overrides: `src/lib/ai/models.ts` (never `claude-fable-*`).
- Tracing seam: `src/lib/ai/trace.ts` (no-op; LangSmith wires in later).
- Real-model smoke test: `npm run smoke:tutor` (needs `ANTHROPIC_API_KEY` in `.env.local`).
```

- [ ] **Step 4: Verify** — `npm test` all pass; `npm run build` succeeds; `npm run smoke:tutor` prints SMOKE OK.

- [ ] **Step 5: Commit**

```bash
git add scripts/smoke-tutor.ts package.json README.md
git commit -m "feat: real-model tutor smoke script"
```

---

## Self-Review Notes

- **Spec coverage (Phase 2A scope):** teacher port w/ version ✓ (§4), notes-only fence ✓, separate-turns enforced structurally ✓, score-first review format ✓, debt-not-a-fight ✓, fresh-context examiner ✓ (§6.4), recap + debt-first warm-ups ✓ (§4/§6.5), model roles + no-Fable rule ✓ (§7), tracing seam ✓, server-authoritative gates ✓. Deliberately deferred to 2B: API routes, chat UI, warm-up MCQ delivery in the live flow (queue is computed and stored; consumption is a 2B route/UI concern), missions, media display, content expansion, streaks, eval suite vs real models.
- **Type consistency:** `TextGen`/`Classify`/`ChatTurn` defined once in Task 1, imported everywhere; `Effect` defined in Task 4 and consumed by 6-7; `renderMcq` format identical in tutor and examiner (duplicated 6-line helper — accepted duplication to keep examiner free of tutor imports); `SessionState` phases cover recap (reserved for 2B route usage), teaching, quiz_offer, quizzing, unit_exam, unit_done.
- **Placeholder scan:** none — all code complete; Hebrew strings are final product copy.
