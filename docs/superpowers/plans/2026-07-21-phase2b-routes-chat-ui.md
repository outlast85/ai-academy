# Phase 2B — Tutor Routes + Chat UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the Phase 2A tutor engine usable: a streaming turn API, an RTL chat page with recap/warm-up delivery and onboarding, a daily message cap, and expanded agents-course content.

**Architecture:** All new server logic lives in `src/lib/` behind structurally-typed db parameters (house pattern) so every test injects fakes; the API route is a thin Clerk+SSE shell around `runTutorTurn`. The engine gains one deterministic extension (warm-up MCQ delivery in phase `"recap"`); streaming is implemented entirely in `gen.ts` + the route (tee pattern) — the FSM never changes its contract.

**Tech Stack:** Next.js 16 (route handlers, `src/proxy.ts`), Clerk v7, Prisma 7 (`@/generated/prisma/client`), ai@7 `streamText` (with `instructions:`, NOT deprecated `system:`), zod 4, Vitest 4 + Testing Library, Tailwind 4.

**Spec:** `docs/superpowers/specs/2026-07-21-phase2b-routes-chat-ui-design.md` (this plan implements it; parent product spec is `2026-07-20-hebrew-ai-learning-app-design.md`).

## Global Constraints

- **Branch:** all work on `feat/phase2b-routes-chat` off `master` (create in Task 1). Never push master, never `vercel deploy`.
- **`claude-fable-*` model ids are rejected by `resolveModels` — owner rule, never remove or bypass.**
- **Routes drive sessions ONLY through `handleTurn(deps, ctx, buildExam(unit), state, message)`** — never `studentTurn` directly; `buildExam(unit)` output is always injected.
- Prisma client imports from `@/generated/prisma/client`, **never** `@prisma/client`. No schema changes / migrations in this phase — all models already exist.
- Only `src/lib/ai/gen.ts` (and `scripts/`) may import the AI SDK. Engine/lib code receives `TextGen`/`Classify` by injection. Every model call goes through `trace()`.
- The engine takes time as a `now: Date` parameter — no `Date.now()`/`new Date()` inside `src/lib/engine/` or `src/lib/progress.ts` functions.
- All DB-touching lib functions take a structurally-typed db parameter (like `UserDb`/`EnrollDb`/`ProgressDb`) so tests pass plain fake objects.
- Hebrew strings shown to students are final product copy — copy them EXACTLY as written here. Daily-cap copy (owner decision 2026-07-21): **«הגעת למגבלה היומית — נתראה מחר!»**. Cap default **200**, env override `TUTOR_DAILY_CAP`, Israel-midnight reset.
- ai@7 drift: pass `instructions:` (the `system:` option is deprecated). Clerk v7: `<Show when="signed-in">` not `SignedIn`. Next 16: middleware lives in `src/proxy.ts`; page `params` is a `Promise`.
- Tests live in `tests/**` only (vitest picks up nothing else). `npm test` must stay green with **no network/DB** — fakes only. `npm run build` is the content-validation gate.
- `.env.local` holds live keys — never print or commit it.

---

### Task 1: Engine — warm-up delivery in phase "recap" + mid-exam consent fix

**Files:**
- Modify: `src/lib/engine/router.ts:35` (number-parse condition)
- Modify: `src/lib/engine/tutor.ts` (add `beginRecap`, `warmupTurn`, `resumeAfterWarmup`; extend `handleTurn`)
- Test: `tests/warmup.test.ts` (new), `tests/router.test.ts` (add one case), `tests/tutor.test.ts` (add mid-exam consent case)

**Interfaces:**
- Consumes: `SessionState` (`phase: "recap"`, `warmupQueue: string[]` — both already in `state.ts`), `renderMcq`/`teachConcept`/`system` (private helpers already in `tutor.ts`), `buildAnswerPrompt` (from `teacher.ts`), `routeMessage`, `Effect`.
- Produces: `beginRecap(ctx: TutorCtx, state: SessionState, recapReply: string, warmupQueue: string[]): TurnResult` (pure, exported from `tutor.ts`) — Task 4 calls it after `buildRecap`. `handleTurn` now dispatches phase `"recap"` internally; its signature is unchanged.

Background: 2A computes `warmupQueue` (`buildRecap` in `recap.ts`) and reserved phase `"recap"`, but nothing consumes it. Also, 2A's final review flagged: a stray consent word mid-exam shows the EXAM_OFFER text. **Do not "fix" that by passing `exam` into the fallback `studentTurn`** — that would let a consent word RESTART the exam and wipe `examAnswers`. Handle consent mid-exam explicitly instead (Step 3).

- [ ] **Step 0: Create the branch**

```bash
cd ~/Desktop/ai-academy && git checkout master && git pull --ff-only && git checkout -b feat/phase2b-routes-chat
```

- [ ] **Step 1: Write the failing tests**

Add to `tests/router.test.ts` (match the file's existing style — it tests `routeMessage` with a fake classify):

```ts
it("parses numeric MCQ answers during recap warm-ups", async () => {
  const classify = vi.fn();
  const state = { ...initialState(), phase: "recap" as const, warmupQueue: ["c1"] };
  const r = await routeMessage({ classify }, state, "2", 3);
  expect(r).toEqual({ intent: "mcq_answer", answerIndex: 1 });
  expect(classify).not.toHaveBeenCalled();
});
```

Create `tests/warmup.test.ts`:

```ts
import { describe, it, expect, vi } from "vitest";
import { beginRecap, handleTurn, type TutorCtx } from "@/lib/engine/tutor";
import { buildExam } from "@/lib/engine/examiner";
import { initialState, type SessionState } from "@/lib/engine/state";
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
const exam = buildExam(unit);

function deps(genText = "טקסט מהמודל") {
  return { gen: vi.fn().mockResolvedValue(genText), classify: vi.fn().mockResolvedValue("question") };
}

// Session position: student already passed c1 and is on c2 (conceptIndex 1).
const midUnit: SessionState = { ...initialState(), conceptIndex: 1, phase: "quiz_offer" };

describe("beginRecap", () => {
  it("empty queue → recap reply only, phase untouched", () => {
    const r = beginRecap(ctx, midUnit, "תקציר", []);
    expect(r.replies).toEqual(["תקציר"]);
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.effects).toEqual([]);
  });

  it("non-empty queue → phase recap, recap reply + first warm-up MCQ", () => {
    const r = beginRecap(ctx, midUnit, "תקציר", ["c1"]);
    expect(r.state.phase).toBe("recap");
    expect(r.state.warmupQueue).toEqual(["c1"]);
    expect(r.replies).toHaveLength(2);
    expect(r.replies[0]).toBe("תקציר");
    expect(r.replies[1]).toContain("חימום");
    expect(r.replies[1]).toContain("שאלה על ראשון?");
  });

  it("filters concept ids that are not in this unit", () => {
    const r = beginRecap(ctx, midUnit, "תקציר", ["ghost", "c1"]);
    expect(r.state.warmupQueue).toEqual(["c1"]);
  });

  it("all-unknown queue behaves like empty", () => {
    const r = beginRecap(ctx, midUnit, "תקציר", ["ghost"]);
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.replies).toEqual(["תקציר"]);
  });
});

describe("warm-up turns via handleTurn", () => {
  const inRecap: SessionState = { ...midUnit, phase: "recap", warmupQueue: ["c1", "c2"] };

  it("correct answer → score 1/1, effects passed+cleared, next warm-up MCQ", async () => {
    const d = deps();
    const r = await handleTurn(d, ctx, exam, inRecap, "2");
    expect(r.replies[0]).toContain("**הציון שלך: 1 מתוך 1**");
    expect(r.replies[0]).toContain("✅");
    expect(r.replies[1]).toContain("שאלה על שני?");
    expect(r.state.warmupQueue).toEqual(["c2"]);
    expect(r.state.phase).toBe("recap");
    expect(r.effects).toEqual([
      { kind: "concept_passed", conceptId: "c1" },
      { kind: "debt_cleared", conceptId: "c1" },
    ]);
    expect(d.gen).not.toHaveBeenCalled(); // fully deterministic
  });

  it("wrong answer → score 0/1 with correct answer shown, effects failed+logged, still advances the queue", async () => {
    const d = deps();
    const r = await handleTurn(d, ctx, exam, inRecap, "1");
    expect(r.replies[0]).toContain("**הציון שלך: 0 מתוך 1**");
    expect(r.replies[0]).toContain('"נכון"');
    expect(r.state.warmupQueue).toEqual(["c2"]);
    expect(r.effects).toEqual([
      { kind: "concept_failed", conceptId: "c1" },
      { kind: "debt_logged", conceptId: "c1" },
    ]);
  });

  it("last warm-up answered → resume: teach current concept, phase quiz_offer, queue empty", async () => {
    const d = deps("שיעור על מושג שני");
    const lastOne: SessionState = { ...midUnit, phase: "recap", warmupQueue: ["c1"] };
    const r = await handleTurn(d, ctx, exam, lastOne, "2");
    expect(r.replies[0]).toContain("1 מתוך 1");
    expect(r.replies[1]).toContain("החימום הושלם");
    expect(r.replies[1]).toContain("שיעור על מושג שני");
    expect(r.state.phase).toBe("quiz_offer");
    expect(r.state.warmupQueue).toEqual([]);
    expect(r.state.conceptIndex).toBe(1); // position preserved
  });

  it("last warm-up when all concepts are done → exam offer", async () => {
    const d = deps();
    const atEnd: SessionState = { ...initialState(), conceptIndex: 2, phase: "recap", warmupQueue: ["c1"] };
    const r = await handleTurn(d, ctx, exam, atEnd, "2");
    expect(r.replies[1]).toContain("מבחן היחידה");
    expect(r.state.phase).toBe("quiz_offer");
  });

  it("a question during warm-up → answered from the warm-up concept, MCQ re-shown, state unchanged", async () => {
    const d = deps("תשובה קצרה");
    const r = await handleTurn(d, ctx, exam, inRecap, "רגע, למה זה ככה?");
    expect(r.replies[0]).toBe("תשובה קצרה");
    expect(r.replies[1]).toContain("שאלה על ראשון?");
    expect(r.state).toEqual(inRecap);
    const genCall = d.gen.mock.calls[0][0];
    expect(genCall.turns.at(-1).content).toContain("עובדות על מושג ראשון.");
  });

  it("phase recap with an empty queue falls through safely as quiz_offer", async () => {
    const d = deps();
    const weird: SessionState = { ...midUnit, phase: "recap", warmupQueue: [] };
    const r = await handleTurn(d, ctx, exam, weird, "מוכן");
    expect(r.state.phase).toBe("quizzing"); // consent → current concept's MCQ
    expect(r.replies[0]).toContain("שאלה על שני?");
  });
});
```

Add to `tests/tutor.test.ts` (in the existing exam describe block or a new one):

```ts
it("consent word mid-exam re-shows the current exam question and preserves answers", async () => {
  const d = deps();
  const exam = buildExam(unit);
  const midExam = { ...initialState(), conceptIndex: 2, phase: "unit_exam" as const, mcqIndex: 1, examAnswers: [1] };
  const r = await handleTurn(d, ctx, exam, midExam, "כן");
  expect(r.replies[0]).toContain("אנחנו באמצע המבחן");
  expect(r.replies[0]).toContain(exam[1].stem);
  expect(r.state.examAnswers).toEqual([1]); // NOT reset
  expect(r.state.phase).toBe("unit_exam");
  expect(d.gen).not.toHaveBeenCalled();
});
```

(`tests/tutor.test.ts` already imports `handleTurn`; add `import { buildExam } from "@/lib/engine/examiner";` if missing.)

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- warmup` and `npm test -- router` and `npm test -- tutor`
Expected: FAIL — `beginRecap` is not exported; recap-phase numeric parse returns a classify call; mid-exam consent shows EXAM_OFFER text.

- [ ] **Step 3: Implement**

`src/lib/engine/router.ts` — change line 35 only:

```ts
  if (state.phase === "quizzing" || state.phase === "unit_exam" || state.phase === "recap") {
```

`src/lib/engine/tutor.ts` — add after `startTurn` (uses existing private `renderMcq`, `teachConcept`, `system`; add `buildAnswerPrompt` to the existing teacher import if not present):

```ts
const WARMUP_INTRO = "לפני שממשיכים — חימום קצר על מה שכבר עברנו:";
const WARMUP_DONE = "החימום הושלם! ממשיכים מאיפה שעצרנו.";
const EXAM_MIDWAY = "אנחנו באמצע המבחן — בחר תשובה במספר 🙂";

/** Entry into the welcome-back flow. Pure: the route calls buildRecap first,
 * then hands its reply + queue here. Only queue ids that exist in this unit
 * survive; an empty (or fully-filtered) queue means no warm-up phase. */
export function beginRecap(
  ctx: TutorCtx,
  state: SessionState,
  recapReply: string,
  warmupQueue: string[],
): TurnResult {
  const queue = warmupQueue.filter((id) => ctx.unit.concepts.some((c) => c.id === id));
  if (queue.length === 0) {
    return { state, replies: [recapReply], effects: [] };
  }
  const first = ctx.unit.concepts.find((c) => c.id === queue[0])!;
  return {
    state: { ...state, phase: "recap", warmupQueue: queue },
    replies: [recapReply, `${WARMUP_INTRO}\n\n${renderMcq(first.mcqs[0])}`],
    effects: [],
  };
}

async function resumeAfterWarmup(
  deps: TutorDeps,
  ctx: TutorCtx,
  state: SessionState,
): Promise<{ state: SessionState; reply: string }> {
  const cleared: SessionState = { ...state, phase: "quiz_offer", warmupQueue: [] };
  if (cleared.conceptIndex >= ctx.unit.concepts.length) {
    return { state: cleared, reply: EXAM_OFFER };
  }
  const reply = await teachConcept(deps, ctx, cleared);
  return { state: cleared, reply };
}

async function warmupTurn(
  deps: TutorDeps,
  ctx: TutorCtx,
  state: SessionState,
  message: string,
): Promise<TurnResult> {
  // beginRecap filtered the queue against this unit, so the concept exists.
  const concept = ctx.unit.concepts.find((c) => c.id === state.warmupQueue[0])!;
  const mcq = concept.mcqs[0];
  const routed = await routeMessage({ classify: deps.classify }, state, message, mcq.options.length);

  if (routed.intent !== "mcq_answer" || routed.answerIndex === undefined) {
    // Not an answer: respond briefly from the warm-up concept, keep the MCQ pending.
    const answer = await deps.gen({
      system: system(ctx),
      turns: [{ role: "user", content: buildAnswerPrompt(concept, message) }],
    });
    return { state, replies: [answer, renderMcq(mcq)], effects: [] };
  }

  const picked = mcq.options[routed.answerIndex] ?? "";
  const correct = routed.answerIndex === mcq.correctIndex;
  const review = correct
    ? `**הציון שלך: 1 מתוך 1**\n\nבחרת: "${picked}" → ✅ נכון. ${mcq.why}`
    : `**הציון שלך: 0 מתוך 1**\n\nבחרת: "${picked}" → ❌. התשובה הנכונה: "${mcq.options[mcq.correctIndex]}". ${mcq.why}`;
  const effects: Effect[] = correct
    ? [
        { kind: "concept_passed", conceptId: concept.id },
        { kind: "debt_cleared", conceptId: concept.id },
      ]
    : [
        { kind: "concept_failed", conceptId: concept.id },
        { kind: "debt_logged", conceptId: concept.id },
      ];

  const rest = state.warmupQueue.slice(1);
  if (rest.length > 0) {
    const next = ctx.unit.concepts.find((c) => c.id === rest[0])!;
    return {
      state: { ...state, warmupQueue: rest },
      replies: [review, renderMcq(next.mcqs[0])],
      effects,
    };
  }
  const resumed = await resumeAfterWarmup(deps, ctx, { ...state, warmupQueue: rest });
  return { state: resumed.state, replies: [review, `${WARMUP_DONE}\n\n${resumed.reply}`], effects };
}
```

Replace the whole `handleTurn` body with:

```ts
export async function handleTurn(
  deps: TutorDeps,
  ctx: TutorCtx,
  exam: Mcq[],
  state: SessionState,
  message: string,
): Promise<TurnResult & { done?: boolean }> {
  if (state.phase === "recap") {
    if (state.warmupQueue.length > 0) {
      return warmupTurn(deps, { ...ctx, exam }, state, message);
    }
    // Defensive: recap with nothing queued should never persist, but if it
    // does, behave like a normal quiz_offer turn.
    return studentTurn(deps, { ...ctx, exam }, { ...state, phase: "quiz_offer" }, message);
  }
  if (state.phase === "unit_exam") {
    const routed = await routeMessage(
      { classify: deps.classify },
      state,
      message,
      exam[state.mcqIndex]?.options.length ?? 0,
    );
    if (routed.intent === "mcq_answer" && routed.answerIndex !== undefined) {
      return examTurn({ gen: deps.gen }, ctx.unit, exam, state, routed.answerIndex);
    }
    if (routed.intent === "quiz_consent") {
      // Deliberately NOT studentTurn-with-exam: a consent word there would
      // restart the exam and wipe examAnswers (2A review finding).
      return {
        state,
        replies: [`${EXAM_MIDWAY}\n\n${renderMcq(exam[state.mcqIndex])}`],
        effects: [],
      };
    }
    // Other non-answers during an exam: answer briefly, don't advance the exam.
    return studentTurn(deps, ctx, state, message);
  }
  return studentTurn(deps, { ...ctx, exam }, state, message);
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test`
Expected: all suites PASS (including the untouched 73 from 2A).

- [ ] **Step 5: Commit**

```bash
git add src/lib/engine/router.ts src/lib/engine/tutor.ts tests/warmup.test.ts tests/router.test.ts tests/tutor.test.ts
git commit -m "feat: warm-up MCQ delivery in recap phase + mid-exam consent guard"
```

---

### Task 2: Streaming gen seam

**Files:**
- Modify: `src/lib/ai/gen.ts`
- Test: `tests/gen-streaming.test.ts` (new)

**Interfaces:**
- Consumes: `TextGen` type (`src/lib/ai/models.ts`), `trace` (`src/lib/ai/trace.ts` — match the existing `trace("gen", { modelId }, fn)` call shape exactly), ai@7 `streamText`.
- Produces: `makeStreamingGen(modelId: string, onDelta: (text: string) => void): TextGen` — same contract as `makeGen` (resolves the FULL text; the FSM never sees partials), tees deltas to `onDelta` as a side channel. Task 5's route consumes it.

- [ ] **Step 1: Write the failing test**

Create `tests/gen-streaming.test.ts`:

```ts
import { describe, it, expect, vi } from "vitest";

const streamText = vi.fn();
vi.mock("ai", () => ({
  streamText: (...args: unknown[]) => streamText(...args),
  generateText: vi.fn(),
  generateObject: vi.fn(),
}));
vi.mock("@ai-sdk/anthropic", () => ({ anthropic: (id: string) => ({ modelId: id }) }));

import { makeStreamingGen } from "@/lib/ai/gen";

describe("makeStreamingGen", () => {
  it("tees deltas to onDelta and resolves the full text", async () => {
    streamText.mockReturnValue({
      textStream: (async function* () {
        yield "שלום ";
        yield "עולם";
      })(),
      text: Promise.resolve("שלום עולם"),
    });
    const deltas: string[] = [];
    const gen = makeStreamingGen("claude-sonnet-5", (t) => deltas.push(t));
    const full = await gen({ system: "מערכת", turns: [{ role: "user", content: "היי" }] });
    expect(deltas).toEqual(["שלום ", "עולם"]);
    expect(full).toBe("שלום עולם");
    const call = streamText.mock.calls[0][0];
    expect(call.instructions).toBe("מערכת"); // ai@7: instructions, not system
    expect(call.messages).toEqual([{ role: "user", content: "היי" }]);
    expect(call.model).toEqual({ modelId: "claude-sonnet-5" });
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- gen-streaming`
Expected: FAIL — `makeStreamingGen` is not exported.

- [ ] **Step 3: Implement**

In `src/lib/ai/gen.ts`, add `streamText` to the existing `ai` import and append:

```ts
/** Streaming variant of makeGen: same TextGen contract (resolves the full
 * text — the engine never sees partials), but tees text deltas to onDelta so
 * a route can forward them to the browser while the FSM waits for the whole
 * string. Deterministic engine replies never pass through here. */
export function makeStreamingGen(modelId: string, onDelta: (text: string) => void): TextGen {
  return async ({ system, turns }) =>
    trace("gen", { modelId }, async () => {
      const result = streamText({
        model: anthropic(modelId),
        instructions: system,
        messages: turns.map((t) => ({ role: t.role, content: t.content })),
      });
      for await (const delta of result.textStream) onDelta(delta);
      return result.text;
    });
}
```

(If `trace`'s meta parameter type rejects extra keys, keep it exactly `{ modelId }` as shown — do not widen the trace type.)

- [ ] **Step 4: Run the tests**

Run: `npm test`
Expected: PASS. (Note `tests/smoke.test.ts` and existing suites must stay green — `gen.ts` keeps its existing exports untouched.)

- [ ] **Step 5: Commit**

```bash
git add src/lib/ai/gen.ts tests/gen-streaming.test.ts
git commit -m "feat: streaming TextGen variant (tee deltas, resolve full text)"
```

---

### Task 3: Cap, session persistence, unit resolution, user background

**Files:**
- Create: `src/lib/cap.ts`, `src/lib/chat-session.ts`
- Modify: `src/lib/progress.ts` (add `resolveCurrentUnit`), `src/lib/users.ts` (return `background`), `tests/users.test.ts` (fixture gains `background`)
- Test: `tests/cap.test.ts`, `tests/chat-session.test.ts`, `tests/progress.test.ts` (add `resolveCurrentUnit` cases)

**Interfaces:**
- Consumes: `SessionState` (`@/lib/engine/state`), `Course`/`Unit` (`@/lib/content/schema`), `ProgressReadDb` shape.
- Produces (Tasks 4–6 rely on these exact signatures):
  - `CAP_MESSAGE: string`; `dailyCap(env: Record<string, string | undefined>): number`; `israelMidnight(now: Date): Date`; `isCapped(db: CapDb, userId: string, now: Date, cap: number): Promise<boolean>`
  - `getOrCreateSession(db: SessionDb, userId: string, courseSlug: string, unitId: string): Promise<ChatSessionRow>` where `ChatSessionRow = { id: string; state: unknown; lastActiveAt: Date; createdAt: Date }`
  - `loadMessages(db: SessionDb, sessionId: string): Promise<Array<{ role: string; content: string }>>`
  - `hasMessages(db: SessionDb, sessionId: string): Promise<boolean>`
  - `persistTurn(db: SessionWriteDb, sessionId: string, userMessage: string | null, replies: string[], state: SessionState, now: Date): Promise<void>`
  - `resolveCurrentUnit(db: ExamReadDb, userId: string, course: Course): Promise<{ kind: "unit"; unit: Unit; index: number } | { kind: "course_done" }>`
  - `getOrCreateUser` return type becomes `Promise<{ id: string; background: string | null }>`

- [ ] **Step 1: Write the failing tests**

Create `tests/cap.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { CAP_MESSAGE, dailyCap, israelMidnight, isCapped } from "@/lib/cap";

describe("dailyCap", () => {
  it("defaults to 200", () => expect(dailyCap({})).toBe(200));
  it("reads TUTOR_DAILY_CAP", () => expect(dailyCap({ TUTOR_DAILY_CAP: "50" })).toBe(50));
  it("ignores junk values", () => {
    expect(dailyCap({ TUTOR_DAILY_CAP: "abc" })).toBe(200);
    expect(dailyCap({ TUTOR_DAILY_CAP: "-5" })).toBe(200);
  });
});

describe("israelMidnight", () => {
  it("summer (UTC+3): 10:00Z on Jul 21 → midnight is Jul 20 21:00Z", () => {
    const m = israelMidnight(new Date("2026-07-21T10:00:00.000Z"));
    expect(m.toISOString()).toBe("2026-07-20T21:00:00.000Z");
  });
  it("winter (UTC+2): 10:00Z on Jan 15 → midnight is Jan 14 22:00Z", () => {
    const m = israelMidnight(new Date("2026-01-15T10:00:00.000Z"));
    expect(m.toISOString()).toBe("2026-01-14T22:00:00.000Z");
  });
  it("just after local midnight: 21:30Z Jul 20 (00:30 IL Jul 21) → Jul 20 21:00Z", () => {
    const m = israelMidnight(new Date("2026-07-20T21:30:00.000Z"));
    expect(m.toISOString()).toBe("2026-07-20T21:00:00.000Z");
  });
});

describe("isCapped", () => {
  const now = new Date("2026-07-21T10:00:00.000Z");
  function fakeDb(count: number, calls: unknown[] = []) {
    return {
      chatMessage: {
        count: async (args: unknown) => {
          calls.push(args);
          return count;
        },
      },
    };
  }
  it("under the cap → false, counts only today's user messages for this user", async () => {
    const calls: unknown[] = [];
    expect(await isCapped(fakeDb(199, calls), "u1", now, 200)).toBe(false);
    expect(calls[0]).toEqual({
      where: {
        role: "user",
        createdAt: { gte: new Date("2026-07-20T21:00:00.000Z") },
        session: { userId: "u1" },
      },
    });
  });
  it("at the cap → true", async () => expect(await isCapped(fakeDb(200), "u1", now, 200)).toBe(true));
});

it("cap message is the exact owner-approved copy", () => {
  expect(CAP_MESSAGE).toBe("הגעת למגבלה היומית — נתראה מחר!");
});
```

Create `tests/chat-session.test.ts`:

```ts
import { describe, it, expect, vi } from "vitest";
import { getOrCreateSession, hasMessages, loadMessages, persistTurn } from "@/lib/chat-session";
import { initialState } from "@/lib/engine/state";

const now = new Date("2026-07-21T10:00:00.000Z");

describe("getOrCreateSession", () => {
  it("upserts on the composite key and returns the row", async () => {
    const row = { id: "s1", state: null, lastActiveAt: now, createdAt: now };
    const upsert = vi.fn().mockResolvedValue(row);
    const db = { chatSession: { upsert }, chatMessage: { findMany: vi.fn(), findFirst: vi.fn() } };
    expect(await getOrCreateSession(db, "u1", "course", "unit1")).toBe(row);
    expect(upsert).toHaveBeenCalledWith({
      where: { userId_courseSlug_unitId: { userId: "u1", courseSlug: "course", unitId: "unit1" } },
      update: {},
      create: { userId: "u1", courseSlug: "course", unitId: "unit1" },
    });
  });
});

describe("hasMessages / loadMessages", () => {
  it("hasMessages is true when findFirst returns a row", async () => {
    const db = {
      chatSession: { upsert: vi.fn() },
      chatMessage: { findMany: vi.fn(), findFirst: vi.fn().mockResolvedValue({ id: "m1" }) },
    };
    expect(await hasMessages(db, "s1")).toBe(true);
  });
  it("loadMessages orders by createdAt ascending", async () => {
    const findMany = vi.fn().mockResolvedValue([{ role: "tutor", content: "היי" }]);
    const db = { chatSession: { upsert: vi.fn() }, chatMessage: { findMany, findFirst: vi.fn() } };
    expect(await loadMessages(db, "s1")).toEqual([{ role: "tutor", content: "היי" }]);
    expect(findMany).toHaveBeenCalledWith({
      where: { sessionId: "s1" },
      orderBy: { createdAt: "asc" },
      select: { role: true, content: true },
    });
  });
});

describe("persistTurn", () => {
  it("writes user + tutor rows with strictly increasing createdAt, then state + lastActiveAt", async () => {
    const createMany = vi.fn().mockResolvedValue({});
    const update = vi.fn().mockResolvedValue({});
    const db = { chatMessage: { createMany }, chatSession: { update } };
    const state = initialState();
    await persistTurn(db, "s1", "שאלה", ["תשובה א", "תשובה ב"], state, now);
    expect(createMany).toHaveBeenCalledWith({
      data: [
        { sessionId: "s1", role: "user", content: "שאלה", createdAt: new Date(now.getTime()) },
        { sessionId: "s1", role: "tutor", content: "תשובה א", createdAt: new Date(now.getTime() + 1) },
        { sessionId: "s1", role: "tutor", content: "תשובה ב", createdAt: new Date(now.getTime() + 2) },
      ],
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: { state, lastActiveAt: now },
    });
  });
  it("start turns have no user message", async () => {
    const createMany = vi.fn().mockResolvedValue({});
    const update = vi.fn().mockResolvedValue({});
    await persistTurn({ chatMessage: { createMany }, chatSession: { update } }, "s1", null, ["שיעור"], initialState(), now);
    expect(createMany.mock.calls[0][0].data).toEqual([
      { sessionId: "s1", role: "tutor", content: "שיעור", createdAt: new Date(now.getTime()) },
    ]);
  });
});
```

Add to `tests/progress.test.ts` (match its existing fake-db style):

```ts
describe("resolveCurrentUnit", () => {
  const course = {
    slug: "course",
    units: [{ id: "u1" }, { id: "u2" }],
  } as unknown as Course;
  function examDb(passedUnits: string[]) {
    return {
      unitExamResult: {
        findMany: async (args: { where: { unitId: string } }) =>
          passedUnits.includes(args.where.unitId) ? [{ passed: true }] : [],
      },
    };
  }
  it("returns the first unit with no passing exam", async () => {
    const r = await resolveCurrentUnit(examDb([]), "u", course);
    expect(r).toEqual({ kind: "unit", unit: course.units[0], index: 0 });
  });
  it("skips passed units", async () => {
    const r = await resolveCurrentUnit(examDb(["u1"]), "u", course);
    expect(r).toEqual({ kind: "unit", unit: course.units[1], index: 1 });
  });
  it("course_done when every unit is passed", async () => {
    expect(await resolveCurrentUnit(examDb(["u1", "u2"]), "u", course)).toEqual({ kind: "course_done" });
  });
});
```

(Add `resolveCurrentUnit` to the file's `@/lib/progress` import and `import type { Course } from "@/lib/content/schema";` if missing.)

- [ ] **Step 2: Run them to verify they fail**

Run: `npm test -- cap` then `npm test -- chat-session` then `npm test -- progress`
Expected: FAIL — modules/functions don't exist.

- [ ] **Step 3: Implement**

Create `src/lib/cap.ts`:

```ts
// Per-user daily message cap (spec §8 cost control; value + copy are owner
// decisions 2026-07-21). Counts messages the STUDENT sends — never tutor
// replies — across all of the user's sessions, resetting at Israel midnight.

export const CAP_MESSAGE = "הגעת למגבלה היומית — נתראה מחר!";

export function dailyCap(env: Record<string, string | undefined>): number {
  const n = Number.parseInt(env.TUTOR_DAILY_CAP ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : 200;
}

/** The UTC instant of the most recent midnight in Asia/Jerusalem (DST-safe:
 * derived from the wall-clock offset Intl reports for the given instant). */
export function israelMidnight(now: Date): Date {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jerusalem",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
  const elapsedMs =
    ((get("hour") * 60 + get("minute")) * 60 + get("second")) * 1000 + now.getMilliseconds();
  return new Date(now.getTime() - elapsedMs);
}

export type CapDb = {
  chatMessage: {
    count: (args: {
      where: { role: string; createdAt: { gte: Date }; session: { userId: string } };
    }) => Promise<number>;
  };
};

export async function isCapped(db: CapDb, userId: string, now: Date, cap: number): Promise<boolean> {
  const count = await db.chatMessage.count({
    where: { role: "user", createdAt: { gte: israelMidnight(now) }, session: { userId } },
  });
  return count >= cap;
}
```

Create `src/lib/chat-session.ts`:

```ts
import type { SessionState } from "./engine/state";

export type ChatSessionRow = { id: string; state: unknown; lastActiveAt: Date; createdAt: Date };

export type SessionDb = {
  chatSession: {
    upsert: (args: {
      where: { userId_courseSlug_unitId: { userId: string; courseSlug: string; unitId: string } };
      update: Record<string, never>;
      create: { userId: string; courseSlug: string; unitId: string };
    }) => Promise<ChatSessionRow>;
  };
  chatMessage: {
    findMany: (args: {
      where: { sessionId: string };
      orderBy: { createdAt: "asc" };
      select: { role: true; content: true };
    }) => Promise<Array<{ role: string; content: string }>>;
    findFirst: (args: { where: { sessionId: string } }) => Promise<unknown | null>;
  };
};

export async function getOrCreateSession(
  db: SessionDb,
  userId: string,
  courseSlug: string,
  unitId: string,
): Promise<ChatSessionRow> {
  return db.chatSession.upsert({
    where: { userId_courseSlug_unitId: { userId, courseSlug, unitId } },
    update: {},
    create: { userId, courseSlug, unitId },
  });
}

export async function hasMessages(db: SessionDb, sessionId: string): Promise<boolean> {
  return (await db.chatMessage.findFirst({ where: { sessionId } })) !== null;
}

export async function loadMessages(
  db: SessionDb,
  sessionId: string,
): Promise<Array<{ role: string; content: string }>> {
  return db.chatMessage.findMany({
    where: { sessionId },
    orderBy: { createdAt: "asc" },
    select: { role: true, content: true },
  });
}

export type SessionWriteDb = {
  chatMessage: {
    createMany: (args: {
      data: Array<{ sessionId: string; role: string; content: string; createdAt: Date }>;
    }) => Promise<unknown>;
  };
  chatSession: {
    update: (args: {
      where: { id: string };
      data: { state: SessionState; lastActiveAt: Date };
    }) => Promise<unknown>;
  };
};

/** The only writer of chat history. Engine role "assistant" maps to DB role
 * "tutor" upstream (replies arrive already tutor-authored). Explicit +1ms
 * createdAt offsets keep a turn's rows in display order — createMany rows
 * otherwise share one timestamp and interleave on read. */
export async function persistTurn(
  db: SessionWriteDb,
  sessionId: string,
  userMessage: string | null,
  replies: string[],
  state: SessionState,
  now: Date,
): Promise<void> {
  const texts = [
    ...(userMessage === null ? [] : [{ role: "user", content: userMessage }]),
    ...replies.map((content) => ({ role: "tutor", content })),
  ];
  if (texts.length > 0) {
    await db.chatMessage.createMany({
      data: texts.map((t, i) => ({ sessionId, ...t, createdAt: new Date(now.getTime() + i) })),
    });
  }
  await db.chatSession.update({ where: { id: sessionId }, data: { state, lastActiveAt: now } });
}
```

In `src/lib/progress.ts`, append (reusing the existing `ProgressReadDb` member shape):

```ts
export type ExamReadDb = Pick<ProgressReadDb, "unitExamResult">;

/** Server-authoritative unit gate: the current unit is the first one without
 * a passing exam result. Unit N+1 is unreachable until unit N is passed. */
export async function resolveCurrentUnit(
  db: ExamReadDb,
  userId: string,
  course: Course,
): Promise<{ kind: "unit"; unit: Unit; index: number } | { kind: "course_done" }> {
  for (const [index, unit] of course.units.entries()) {
    const passed = await db.unitExamResult.findMany({
      where: { userId, courseSlug: course.slug, unitId: unit.id, passed: true },
    });
    if (passed.length === 0) return { kind: "unit", unit, index };
  }
  return { kind: "course_done" };
}
```

(Change the top import to `import type { Course, Unit } from "./content/schema";`.)

In `src/lib/users.ts`, widen the upsert return so routes get the background (Prisma returns the full row; only the structural type narrows it):

```ts
export type UserDb = {
  user: {
    upsert: (args: {
      where: { clerkId: string };
      update: { email: string };
      create: { clerkId: string; email: string };
    }) => Promise<{ id: string; background: string | null }>;
  };
};

export async function getOrCreateUser(
  db: UserDb,
  clerkId: string,
  email: string,
): Promise<{ id: string; background: string | null }> {
  return db.user.upsert({
    where: { clerkId },
    update: { email },
    create: { clerkId, email },
  });
}
```

In `tests/users.test.ts`, add `background: null` to the fake upsert's resolved value (and to any asserted return values) so the fixture matches the widened type.

- [ ] **Step 4: Run the tests**

Run: `npm test`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/cap.ts src/lib/chat-session.ts src/lib/progress.ts src/lib/users.ts tests/cap.test.ts tests/chat-session.test.ts tests/progress.test.ts tests/users.test.ts
git commit -m "feat: daily cap, chat session persistence, unit gate, user background"
```

---

### Task 4: Turn orchestration (`runTutorTurn`)

**Files:**
- Create: `src/lib/tutor-turn.ts`
- Test: `tests/tutor-turn.test.ts`

**Interfaces:**
- Consumes (exact imports): `handleTurn`, `startTurn`, `beginRecap`, `TutorDeps`, `TutorCtx`, `TurnResult` from `@/lib/engine/tutor`; `buildExam` from `@/lib/engine/examiner`; `needsRecap`, `gapDays`, `buildRecap` from `@/lib/engine/recap`; `parseState` from `@/lib/engine/state`; `getUnitProgress`, `resolveCurrentUnit` types from `@/lib/progress`; `getOrCreateSession`, `hasMessages`, `SessionDb` from `@/lib/chat-session`; `isCapped`, `CAP_MESSAGE`, `CapDb` from `@/lib/cap`.
- Produces (Task 5 relies on these):
  - `turnBodySchema` (zod): `{ slug: string; start?: boolean; message?: string }`, message required unless `start === true`, message max 4000 chars.
  - `type TurnDb = SessionDb & CapDb & ProgressReadDb`
  - `type TurnOutcome = { kind: "capped"; message: string } | { kind: "course_done" } | { kind: "noop" } | { kind: "turn"; sessionId: string; unit: Unit; userMessage: string | null; result: TurnResult & { done?: boolean } }`
  - `runTutorTurn(opts: { deps: TutorDeps; db: TurnDb; user: { id: string; background: string | null }; course: Course; body: { slug: string; start?: boolean; message?: string }; now: Date; cap: number }): Promise<TurnOutcome>`

Semantics (this IS the tutor loop wiring — read carefully):
- `course_done` before anything else (all units passed → no chat).
- Cap check before any model call — a capped user costs zero tokens.
- `start:true` = "the student opened the page": empty session → `startTurn` (tutor speaks first); non-empty session after a >24h gap → recap (`buildRecap` streams through `deps.gen`) then `beginRecap`; otherwise → `noop` (client just shows history).
- A message → **`handleTurn` with `buildExam(unit)`** (Global Constraint).
- The outcome carries everything the route needs to persist; `runTutorTurn` itself only reads (the session upsert is an idempotent get-or-create).

- [ ] **Step 1: Write the failing tests**

Create `tests/tutor-turn.test.ts`:

```ts
import { describe, it, expect, vi } from "vitest";
import { runTutorTurn, turnBodySchema } from "@/lib/tutor-turn";
import { initialState, type SessionState } from "@/lib/engine/state";
import type { Course } from "@/lib/content/schema";

const course = {
  slug: "course",
  title: { he: "קורס", en: "Course" },
  shelf: "applied",
  status: "live",
  description: "ד",
  estimatedHours: 1,
  units: [
    {
      id: "u1",
      title: "יחידה",
      goal: "מטרה",
      estimatedMinutes: 30,
      examPassThreshold: 0.8,
      concepts: [
        {
          id: "c1",
          title: "מושג",
          teachingNotes: "עובדות.",
          mcqs: [{ stem: "שאלה?", options: ["רע", "נכון", "רע2"], correctIndex: 1, why: "כי" }],
        },
      ],
    },
  ],
} as unknown as Course;

const user = { id: "user1", background: "מסעדנות" };
const now = new Date("2026-07-21T10:00:00.000Z");

type FakeDbOpts = {
  msgCount?: number; // cap counter
  sessionAgeHours?: number; // how old lastActiveAt is
  hasHistory?: boolean;
  state?: SessionState;
  examPassed?: boolean;
};

function fakeDb(opts: FakeDbOpts = {}) {
  const lastActiveAt = new Date(now.getTime() - (opts.sessionAgeHours ?? 0) * 3600_000);
  return {
    chatSession: {
      upsert: vi.fn().mockResolvedValue({
        id: "s1",
        state: opts.state ?? null,
        lastActiveAt,
        createdAt: new Date("2026-07-01T00:00:00.000Z"),
      }),
    },
    chatMessage: {
      count: vi.fn().mockResolvedValue(opts.msgCount ?? 0),
      findFirst: vi.fn().mockResolvedValue(opts.hasHistory ? { id: "m1" } : null),
      findMany: vi.fn().mockResolvedValue([]),
    },
    conceptProgress: { findMany: vi.fn().mockResolvedValue([]) },
    debtItem: { findMany: vi.fn().mockResolvedValue([]) },
    unitExamResult: {
      findMany: vi.fn().mockResolvedValue(opts.examPassed ? [{ passed: true }] : []),
    },
  };
}

function deps(genText = "טקסט") {
  return { gen: vi.fn().mockResolvedValue(genText), classify: vi.fn().mockResolvedValue("question") };
}

describe("turnBodySchema", () => {
  it("accepts start-only and message bodies, rejects empty", () => {
    expect(turnBodySchema.safeParse({ slug: "c", start: true }).success).toBe(true);
    expect(turnBodySchema.safeParse({ slug: "c", message: "היי" }).success).toBe(true);
    expect(turnBodySchema.safeParse({ slug: "c" }).success).toBe(false);
    expect(turnBodySchema.safeParse({ slug: "c", message: "" }).success).toBe(false);
  });
});

describe("runTutorTurn", () => {
  it("course fully passed → course_done, nothing else touched", async () => {
    const db = fakeDb({ examPassed: true });
    const d = deps();
    const r = await runTutorTurn({ deps: d, db, user, course, body: { slug: "course", message: "היי" }, now, cap: 200 });
    expect(r).toEqual({ kind: "course_done" });
    expect(d.gen).not.toHaveBeenCalled();
    expect(db.chatSession.upsert).not.toHaveBeenCalled();
  });

  it("capped user → capped outcome with the exact copy, zero model calls", async () => {
    const db = fakeDb({ msgCount: 200 });
    const d = deps();
    const r = await runTutorTurn({ deps: d, db, user, course, body: { slug: "course", message: "היי" }, now, cap: 200 });
    expect(r).toEqual({ kind: "capped", message: "הגעת למגבלה היומית — נתראה מחר!" });
    expect(d.gen).not.toHaveBeenCalled();
    expect(d.classify).not.toHaveBeenCalled();
  });

  it("start on an empty session → startTurn teaches concept 0 with the student's background", async () => {
    const db = fakeDb({ hasHistory: false });
    const d = deps("שיעור ראשון");
    const r = await runTutorTurn({ deps: d, db, user, course, body: { slug: "course", start: true }, now, cap: 200 });
    expect(r.kind).toBe("turn");
    if (r.kind !== "turn") return;
    expect(r.userMessage).toBeNull();
    expect(r.result.replies[0]).toContain("שיעור ראשון");
    expect(r.result.state.phase).toBe("quiz_offer");
    expect(d.gen.mock.calls[0][0].system).toContain("מסעדנות");
  });

  it("start with history but no gap → noop", async () => {
    const db = fakeDb({ hasHistory: true, sessionAgeHours: 2 });
    const d = deps();
    const r = await runTutorTurn({ deps: d, db, user, course, body: { slug: "course", start: true }, now, cap: 200 });
    expect(r).toEqual({ kind: "noop" });
    expect(d.gen).not.toHaveBeenCalled();
  });

  it("start with history after >24h → recap turn (no-progress fast path: zero gen calls)", async () => {
    const db = fakeDb({ hasHistory: true, sessionAgeHours: 30 });
    const d = deps("תקציר חם");
    const r = await runTutorTurn({ deps: d, db, user, course, body: { slug: "course", start: true }, now, cap: 200 });
    expect(r.kind).toBe("turn");
    if (r.kind !== "turn") return;
    expect(r.result.replies[0]).toBe("ברוכים השבים! ממשיכים מאיפה שעצרנו.");
    // (no passed concepts/debt in this fake → buildRecap's no-progress fast path, no warm-ups)
    expect(r.result.state.phase).toBe("teaching"); // unchanged initialState phase
  });

  it("a message → handleTurn runs with the injected exam (state says unit_exam → examTurn path)", async () => {
    const examState: SessionState = { ...initialState(), conceptIndex: 1, phase: "unit_exam", mcqIndex: 0, examAnswers: [] };
    const db = fakeDb({ hasHistory: true, state: examState });
    const d = deps("סקירת בוחן");
    const r = await runTutorTurn({ deps: d, db, user, course, body: { slug: "course", message: "2" }, now, cap: 200 });
    expect(r.kind).toBe("turn");
    if (r.kind !== "turn") return;
    // one-concept unit: answering q1 correctly finishes the exam
    expect(r.result.replies[0]).toContain("תוצאת המבחן: 1 מתוך 1");
    expect(r.result.effects.some((e) => e.kind === "exam_result")).toBe(true);
    expect(r.userMessage).toBe("2");
  });

  it("garbage persisted state falls back to initialState instead of crashing", async () => {
    const db = fakeDb({ hasHistory: true, state: { totally: "broken" } as unknown as SessionState });
    const d = deps("שיעור");
    const r = await runTutorTurn({ deps: d, db, user, course, body: { slug: "course", message: "היי" }, now, cap: 200 });
    expect(r.kind).toBe("turn");
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- tutor-turn`
Expected: FAIL — module doesn't exist.

- [ ] **Step 3: Implement**

Create `src/lib/tutor-turn.ts`:

```ts
import { z } from "zod";
import type { Course, Unit } from "./content/schema";
import { buildExam } from "./engine/examiner";
import { buildRecap, gapDays, needsRecap } from "./engine/recap";
import { parseState } from "./engine/state";
import {
  beginRecap,
  handleTurn,
  startTurn,
  type TurnResult,
  type TutorCtx,
  type TutorDeps,
} from "./engine/tutor";
import { CAP_MESSAGE, isCapped, type CapDb } from "./cap";
import { getOrCreateSession, hasMessages, type SessionDb } from "./chat-session";
import { getUnitProgress, resolveCurrentUnit, type ProgressReadDb } from "./progress";

export const turnBodySchema = z
  .object({
    slug: z.string().min(1),
    start: z.boolean().optional(),
    message: z.string().min(1).max(4000).optional(),
  })
  .refine((b) => b.start === true || typeof b.message === "string", {
    message: "message required unless start",
  });

export type TurnDb = SessionDb & CapDb & ProgressReadDb;

export type TurnOutcome =
  | { kind: "capped"; message: string }
  | { kind: "course_done" }
  | { kind: "noop" }
  | {
      kind: "turn";
      sessionId: string;
      unit: Unit;
      userMessage: string | null;
      result: TurnResult & { done?: boolean };
    };

/** The whole tutor-turn pipeline minus IO: reads only (the session upsert is
 * an idempotent get-or-create). The route persists `turn` outcomes in one
 * transaction. Order matters: course gate → cap (before ANY model call) →
 * session → start/recap/handleTurn. */
export async function runTutorTurn(opts: {
  deps: TutorDeps;
  db: TurnDb;
  user: { id: string; background: string | null };
  course: Course;
  body: { slug: string; start?: boolean; message?: string };
  now: Date;
  cap: number;
}): Promise<TurnOutcome> {
  const { deps, db, user, course, body, now, cap } = opts;

  const resolved = await resolveCurrentUnit(db, user.id, course);
  if (resolved.kind === "course_done") return { kind: "course_done" };
  const unit = resolved.unit;

  if (await isCapped(db, user.id, now, cap)) return { kind: "capped", message: CAP_MESSAGE };

  const session = await getOrCreateSession(db, user.id, course.slug, unit.id);
  const state = parseState(session.state);
  const ctx: TutorCtx = {
    courseTitle: course.title.he,
    courseSlug: course.slug,
    certPrep: course.shelf === "cert",
    unit,
    studentBackground: user.background ?? undefined,
  };
  const exam = buildExam(unit);

  if (body.start) {
    const history = await hasMessages(db, session.id);
    if (!history) {
      const result = await startTurn(deps, ctx, state);
      return { kind: "turn", sessionId: session.id, unit, userMessage: null, result };
    }
    if (needsRecap(session.lastActiveAt, now)) {
      const progress = await getUnitProgress(db, user.id, course.slug, unit);
      const recap = await buildRecap(
        { gen: deps.gen },
        {
          unit,
          passedRows: progress.passedRows,
          openDebtIds: progress.openDebtIds,
          gapDays: gapDays(session.lastActiveAt, now),
        },
      );
      const result = beginRecap(ctx, state, recap.reply, recap.warmupQueue);
      return { kind: "turn", sessionId: session.id, unit, userMessage: null, result };
    }
    return { kind: "noop" };
  }

  const result = await handleTurn(deps, ctx, exam, state, body.message ?? "");
  return { kind: "turn", sessionId: session.id, unit, userMessage: body.message ?? "", result };
}
```

- [ ] **Step 4: Run the tests**

Run: `npm test`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/tutor-turn.ts tests/tutor-turn.test.ts
git commit -m "feat: tutor turn orchestration (gates, cap, recap, engine dispatch)"
```

---

### Task 5: SSE turn route + route protection

**Files:**
- Create: `src/lib/sse.ts`, `src/app/api/tutor/turn/route.ts`
- Modify: `src/proxy.ts:5` (protect `/learn` and `/api/tutor`)
- Test: `tests/sse.test.ts`

**Interfaces:**
- Consumes: everything Task 4 produces; `makeStreamingGen` (Task 2), `makeClassify`, `resolveModels`; `persistTurn` (Task 3), `applyEffects` (`@/lib/progress`); `db` (`@/lib/db` — the real Prisma client satisfies `TurnDb`, `SessionWriteDb`, and `ProgressDb` structurally); Clerk `auth`/`currentUser` (same pattern as `src/app/api/enroll/route.ts`).
- Produces: `POST /api/tutor/turn` — SSE (`text/event-stream`) response whose events are single-line JSON after `data: `:
  - `{"type":"delta","text":string}` — model text as it generates (tutor/recap gen calls only)
  - `{"type":"done","replies":string[],"phase":string}` — authoritative full replies; the client REPLACES any streamed preview with these. `phase` is the persisted `state.phase`, or the literals `"capped" | "course_done" | "noop"`.
  - `{"type":"error","message":string}` — Hebrew retry line; nothing was persisted.
  - `sseEncode(event: object): string` from `@/lib/sse` (exported for the client test too).

Model roles note: `TutorDeps` carries ONE `gen`, so the examiner's end-of-exam review also runs on the tutor model here. That is 2A's deps design, both roles default to the same model, and the launch models are bake-off-decided — leave `models.examiner` unused; do not fork the deps type.

- [ ] **Step 1: Write the failing test**

Create `tests/sse.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { sseEncode } from "@/lib/sse";

describe("sseEncode", () => {
  it("frames a JSON event", () => {
    expect(sseEncode({ type: "delta", text: "א" })).toBe('data: {"type":"delta","text":"א"}\n\n');
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- sse`
Expected: FAIL — module doesn't exist.

- [ ] **Step 3: Implement**

Create `src/lib/sse.ts`:

```ts
export function sseEncode(event: object): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}
```

Create `src/app/api/tutor/turn/route.ts`:

```ts
import { auth, currentUser } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getOrCreateUser } from "@/lib/users";
import { getEnrolledSlugs } from "@/lib/enroll";
import { getCourse } from "@/lib/content/load";
import { resolveModels } from "@/lib/ai/models";
import { makeClassify, makeStreamingGen } from "@/lib/ai/gen";
import { runTutorTurn, turnBodySchema } from "@/lib/tutor-turn";
import { persistTurn } from "@/lib/chat-session";
import { applyEffects } from "@/lib/progress";
import { dailyCap } from "@/lib/cap";
import { sseEncode } from "@/lib/sse";

export async function POST(req: Request) {
  const { userId: clerkId } = await auth();
  if (!clerkId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const clerkUser = await currentUser();
  const user = await getOrCreateUser(db, clerkId, clerkUser?.emailAddresses[0]?.emailAddress ?? "");

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: "bad_json" }, { status: 400 });
  }
  const parsed = turnBodySchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "bad_body" }, { status: 400 });

  const course = getCourse(parsed.data.slug);
  if (!course || course.status !== "live") {
    return NextResponse.json({ error: "course_not_found" }, { status: 404 });
  }
  const enrolled = (await getEnrolledSlugs(db, user.id)).includes(course.slug);
  if (!enrolled) return NextResponse.json({ error: "not_enrolled" }, { status: 403 });

  const models = resolveModels(process.env);
  const cap = dailyCap(process.env);
  const now = new Date();
  const body = parsed.data;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder();
      const send = (event: object) => controller.enqueue(encoder.encode(sseEncode(event)));
      try {
        const deps = {
          gen: makeStreamingGen(models.tutor, (text) => send({ type: "delta", text })),
          classify: makeClassify(models.router),
        };
        const outcome = await runTutorTurn({ deps, db, user, course, body, now, cap });

        if (outcome.kind === "capped") {
          send({ type: "done", replies: [outcome.message], phase: "capped" });
        } else if (outcome.kind === "course_done") {
          send({ type: "done", replies: [], phase: "course_done" });
        } else if (outcome.kind === "noop") {
          send({ type: "done", replies: [], phase: "noop" });
        } else {
          // Persist ONLY after the engine succeeded: a failed model call must
          // cost nothing (no history row, no cap tick, no state change).
          await db.$transaction(async (tx) => {
            await persistTurn(
              tx,
              outcome.sessionId,
              outcome.userMessage,
              outcome.result.replies,
              outcome.result.state,
              now,
            );
            await applyEffects(tx, user.id, course.slug, outcome.result.effects, now);
          });
          send({ type: "done", replies: outcome.result.replies, phase: outcome.result.state.phase });
        }
      } catch (err) {
        console.error("tutor turn failed", err);
        send({ type: "error", message: "משהו השתבש. נסו שוב." });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
```

In `src/proxy.ts`, extend the matcher line:

```ts
const isProtected = createRouteMatcher([
  "/dashboard(.*)",
  "/learn(.*)",
  "/api/enroll(.*)",
  "/api/notify(.*)",
  "/api/tutor(.*)",
]);
```

- [ ] **Step 4: Run tests + type-check the route**

Run: `npm test` then `npm run build`
Expected: tests PASS; build succeeds (this is where the Prisma-client-satisfies-structural-types claim is proven — if `db.$transaction`'s `tx` fails a structural type, fix the structural type, never cast).

- [ ] **Step 5: Commit**

```bash
git add src/lib/sse.ts src/app/api/tutor/turn/route.ts src/proxy.ts tests/sse.test.ts
git commit -m "feat: streaming tutor turn route with transactional persistence"
```

---

### Task 6: Chat UI — /learn page, chat panel, onboarding, dashboard entry

**Files:**
- Create: `src/app/learn/[slug]/page.tsx`, `src/app/learn/actions.ts`, `src/components/chat/ChatPanel.tsx`, `src/components/chat/MessageBubble.tsx`, `src/components/chat/BackgroundForm.tsx`
- Modify: `src/app/dashboard/page.tsx` (המשך ללמוד button)
- Test: `tests/message-bubble.test.tsx`, `tests/chat-panel.test.tsx`

**Interfaces:**
- Consumes: Task 5's SSE event contract; Task 3's `getOrCreateSession`/`loadMessages`/`resolveCurrentUnit`/`getOrCreateUser`; `needsRecap` (`@/lib/engine/recap`); `getCourse`, `getEnrolledSlugs`, `db` (existing).
- Produces: `/learn/[slug]` page; `saveBackground(background: string): Promise<void>` server action; `ChatPanel` props: `{ slug: string; initialMessages: Array<{ role: string; content: string }>; autoStart: boolean; needsBackground: boolean }`.

UI conventions (match Phase 1): dark theme, `rounded-xl border border-zinc-800 bg-zinc-900/60` cards, Hebrew RTL by default (`<html dir="rtl">` is global). Use `dir="auto"` on message text so English/code lines render LTR inside the RTL page. Styling stays clean-minimal — the look is decided later in the design pass with Gal (his gate); do not invest in visual polish here.

- [ ] **Step 1: Write the failing component tests**

Create `tests/message-bubble.test.tsx`:

```tsx
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MessageBubble } from "@/components/chat/MessageBubble";

describe("MessageBubble", () => {
  it("renders tutor text with **bold** as <strong>", () => {
    render(<MessageBubble role="tutor" content={"**הציון שלך: 1 מתוך 1**\n\nכל הכבוד"} />);
    expect(screen.getByText("הציון שלך: 1 מתוך 1").tagName).toBe("STRONG");
    expect(screen.getByText(/כל הכבוד/)).toBeInTheDocument();
  });
  it("marks user messages distinctly", () => {
    const { container } = render(<MessageBubble role="user" content="שאלה" />);
    expect(container.querySelector('[data-role="user"]')).not.toBeNull();
  });
});
```

Create `tests/chat-panel.test.tsx`:

```tsx
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ChatPanel } from "@/components/chat/ChatPanel";
import { sseEncode } from "@/lib/sse";

function sseResponse(events: object[]) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const e of events) controller.enqueue(encoder.encode(sseEncode(e)));
      controller.close();
    },
  });
  return { ok: true, body: stream } as Response;
}

afterEach(() => vi.unstubAllGlobals());

describe("ChatPanel", () => {
  it("renders initial history", () => {
    render(
      <ChatPanel
        slug="course"
        initialMessages={[{ role: "tutor", content: "שלום!" }]}
        autoStart={false}
        needsBackground={false}
      />,
    );
    expect(screen.getByText("שלום!")).toBeInTheDocument();
  });

  it("sending a message appends the user bubble and then the done replies", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      sseResponse([
        { type: "delta", text: "תשו" },
        { type: "done", replies: ["תשובה מלאה"], phase: "quiz_offer" },
      ]),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<ChatPanel slug="course" initialMessages={[]} autoStart={false} needsBackground={false} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "שאלה שלי" } });
    fireEvent.click(screen.getByRole("button", { name: "שליחה" }));
    expect(screen.getByText("שאלה שלי")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("תשובה מלאה")).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/tutor/turn",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ slug: "course", message: "שאלה שלי" }) }),
    );
  });

  it("autoStart fires a start call on mount", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(sseResponse([{ type: "done", replies: ["שיעור ראשון"], phase: "quiz_offer" }]));
    vi.stubGlobal("fetch", fetchMock);
    render(<ChatPanel slug="course" initialMessages={[]} autoStart={true} needsBackground={false} />);
    await waitFor(() => expect(screen.getByText("שיעור ראשון")).toBeInTheDocument());
    expect(fetchMock.mock.calls[0][1].body).toBe(JSON.stringify({ slug: "course", start: true }));
  });

  it("shows the background form first when needed", () => {
    render(<ChatPanel slug="course" initialMessages={[]} autoStart={true} needsBackground={true} />);
    expect(screen.getByText(/במה אתה עוסק/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "הודעה" })).toBeNull();
  });

  it("error event shows the retry line and re-enables input", async () => {
    const fetchMock = vi.fn().mockResolvedValue(sseResponse([{ type: "error", message: "משהו השתבש. נסו שוב." }]));
    vi.stubGlobal("fetch", fetchMock);
    render(<ChatPanel slug="course" initialMessages={[]} autoStart={false} needsBackground={false} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "היי" } });
    fireEvent.click(screen.getByRole("button", { name: "שליחה" }));
    await waitFor(() => expect(screen.getByText("משהו השתבש. נסו שוב.")).toBeInTheDocument());
    expect(screen.getByRole("textbox")).not.toBeDisabled();
  });
});
```

Note: `BackgroundForm` imports a server action; the chat-panel test must mock it. Add at the top of `tests/chat-panel.test.tsx` (before the component import):

```ts
vi.mock("@/app/learn/actions", () => ({ saveBackground: vi.fn().mockResolvedValue(undefined) }));
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npm test -- message-bubble` and `npm test -- chat-panel`
Expected: FAIL — components don't exist.

- [ ] **Step 3: Implement the components**

Create `src/components/chat/MessageBubble.tsx`:

```tsx
// Engine replies use exactly one markdown feature: **bold** (score lines).
// Render that inline and nothing else — no markdown dependency.
function renderBold(text: string) {
  return text
    .split(/\*\*(.+?)\*\*/g)
    .map((part, i) => (i % 2 === 1 ? <strong key={i}>{part}</strong> : part));
}

export function MessageBubble({ role, content }: { role: string; content: string }) {
  const isUser = role === "user";
  return (
    // RTL page: main axis starts at the right. Tutor sits right (start),
    // student sits left (end) — mirrored WhatsApp convention.
    <div className={isUser ? "flex justify-end" : "flex justify-start"} data-role={role}>
      <div
        dir="auto"
        className={
          isUser
            ? "max-w-[85%] whitespace-pre-wrap rounded-2xl bg-white px-4 py-2.5 text-zinc-900"
            : "max-w-[85%] whitespace-pre-wrap rounded-2xl border border-zinc-800 bg-zinc-900/60 px-4 py-2.5"
        }
      >
        {renderBold(content)}
      </div>
    </div>
  );
}
```

Create `src/components/chat/BackgroundForm.tsx`:

```tsx
"use client";

import { useState, useTransition } from "react";
import { saveBackground } from "@/app/learn/actions";

// Onboarding (parent spec §4): the tutor personalizes analogies to the
// student's world. Skippable — skipping just means default analogies and
// being asked again next visit.
export function BackgroundForm({ onDone }: { onDone: () => void }) {
  const [value, setValue] = useState("");
  const [pending, startTransition] = useTransition();

  function submit() {
    startTransition(async () => {
      if (value.trim()) await saveBackground(value);
      onDone();
    });
  }

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
      <h2 className="font-semibold">רגע לפני שמתחילים 🙂</h2>
      <p className="mt-1 text-sm text-zinc-400">במה אתה עוסק? (כדי שההסברים ידברו בשפה שלך)</p>
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && submit()}
        placeholder="למשל: מסעדנות, הנהלת חשבונות, צבא…"
        className="mt-3 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 outline-none focus:border-zinc-500"
      />
      <div className="mt-3 flex gap-3">
        <button
          onClick={submit}
          disabled={pending}
          className="rounded-lg bg-white px-4 py-2 text-sm font-medium text-zinc-900 disabled:opacity-50"
        >
          מתחילים
        </button>
        <button onClick={() => onDone()} disabled={pending} className="text-sm text-zinc-400 hover:text-zinc-200">
          דלג
        </button>
      </div>
    </div>
  );
}
```

Create `src/components/chat/ChatPanel.tsx`:

```tsx
"use client";

import { useEffect, useRef, useState } from "react";
import { MessageBubble } from "./MessageBubble";
import { BackgroundForm } from "./BackgroundForm";

type Msg = { role: string; content: string };
type SseEvent =
  | { type: "delta"; text: string }
  | { type: "done"; replies: string[]; phase: string }
  | { type: "error"; message: string };

export function ChatPanel({
  slug,
  initialMessages,
  autoStart,
  needsBackground,
}: {
  slug: string;
  initialMessages: Msg[];
  autoStart: boolean;
  needsBackground: boolean;
}) {
  const [messages, setMessages] = useState<Msg[]>(initialMessages);
  const [draft, setDraft] = useState("");
  // null = idle; "" or text = a turn is streaming (input locked — also our
  // concurrency guard: one in-flight turn per session).
  const [streaming, setStreaming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<string | null>(null);
  const [askBackground, setAskBackground] = useState(needsBackground);
  const started = useRef(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  async function runTurn(body: { slug: string; start?: true; message?: string }) {
    setStreaming("");
    setError(null);
    try {
      const res = await fetch("/api/tutor/turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok || !res.body) throw new Error(`http ${res.status}`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";
        for (const frame of frames) {
          if (!frame.startsWith("data: ")) continue;
          const event = JSON.parse(frame.slice(6)) as SseEvent;
          if (event.type === "delta") {
            setStreaming((t) => (t ?? "") + event.text);
          } else if (event.type === "done") {
            // The streamed text was a preview; these are the authoritative
            // replies (deterministic MCQs/score lines never streamed).
            setMessages((m) => [...m, ...event.replies.map((content) => ({ role: "tutor", content }))]);
            setPhase(event.phase);
          } else {
            setError(event.message);
          }
        }
      }
    } catch {
      setError("החיבור נכשל. נסו שוב.");
    } finally {
      setStreaming(null);
    }
  }

  useEffect(() => {
    if (autoStart && !askBackground && !started.current) {
      started.current = true;
      void runTurn({ slug, start: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, askBackground]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streaming]);

  function send() {
    const text = draft.trim();
    if (!text || streaming !== null) return;
    setMessages((m) => [...m, { role: "user", content: text }]);
    setDraft("");
    void runTurn({ slug, message: text });
  }

  if (askBackground) return <BackgroundForm onDone={() => setAskBackground(false)} />;

  return (
    <div className="flex h-[70vh] flex-col">
      <div className="flex-1 space-y-3 overflow-y-auto pb-4">
        {messages.map((m, i) => (
          <MessageBubble key={i} role={m.role} content={m.content} />
        ))}
        {streaming !== null && (
          <MessageBubble role="tutor" content={streaming.length > 0 ? streaming : "…"} />
        )}
        {error && <p className="text-sm text-red-400">{error}</p>}
        {phase === "unit_done" && (
          <button
            onClick={() => window.location.reload()}
            className="rounded-lg bg-white px-4 py-2 text-sm font-medium text-zinc-900"
          >
            ממשיכים ליחידה הבאה
          </button>
        )}
        <div ref={bottomRef} />
      </div>
      <div className="flex gap-2 border-t border-zinc-800 pt-3">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && send()}
          disabled={streaming !== null}
          placeholder="כתבו הודעה…"
          aria-label="הודעה"
          className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 outline-none focus:border-zinc-500 disabled:opacity-50"
        />
        <button
          onClick={send}
          disabled={streaming !== null || draft.trim() === ""}
          className="rounded-lg bg-white px-4 py-2 font-medium text-zinc-900 disabled:opacity-50"
        >
          שליחה
        </button>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Run the component tests**

Run: `npm test`
Expected: all PASS.

- [ ] **Step 5: Implement the page, action, and dashboard entry**

Create `src/app/learn/actions.ts`:

```ts
"use server";

import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";

export async function saveBackground(background: string): Promise<void> {
  const { userId: clerkId } = await auth();
  if (!clerkId) return;
  const trimmed = background.trim().slice(0, 200);
  if (!trimmed) return;
  await db.user.update({ where: { clerkId }, data: { background: trimmed } });
}
```

Create `src/app/learn/[slug]/page.tsx`:

```tsx
import { auth, currentUser } from "@clerk/nextjs/server";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getOrCreateUser } from "@/lib/users";
import { getEnrolledSlugs } from "@/lib/enroll";
import { getCourse } from "@/lib/content/load";
import { resolveCurrentUnit } from "@/lib/progress";
import { getOrCreateSession, loadMessages } from "@/lib/chat-session";
import { needsRecap } from "@/lib/engine/recap";
import { ChatPanel } from "@/components/chat/ChatPanel";

export default async function LearnPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { userId: clerkId } = await auth();
  if (!clerkId) return null; // proxy redirects; safety net

  const clerkUser = await currentUser();
  const user = await getOrCreateUser(db, clerkId, clerkUser?.emailAddresses[0]?.emailAddress ?? "");

  const course = getCourse(slug);
  if (!course || course.status !== "live") notFound();
  if (!(await getEnrolledSlugs(db, user.id)).includes(course.slug)) redirect(`/courses/${slug}`);

  const resolved = await resolveCurrentUnit(db, user.id, course);
  if (resolved.kind === "course_done") {
    return (
      <div className="rounded-xl border border-zinc-800 p-8 text-center">
        <h1 className="text-2xl font-bold">סיימת את הקורס! 🎉</h1>
        <p className="mt-2 text-zinc-400">{course.title.he} — כל היחידות הושלמו.</p>
      </div>
    );
  }

  const session = await getOrCreateSession(db, user.id, course.slug, resolved.unit.id);
  const messages = await loadMessages(db, session.id);
  const recapDue = messages.length > 0 && needsRecap(session.lastActiveAt, new Date());

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-bold">{course.title.he}</h1>
        <p className="text-sm text-zinc-400">
          יחידה {resolved.index + 1} מתוך {course.units.length}: {resolved.unit.title}
        </p>
      </header>
      <ChatPanel
        slug={course.slug}
        initialMessages={messages}
        autoStart={messages.length === 0 || recapDue}
        needsBackground={user.background === null}
      />
    </div>
  );
}
```

In `src/app/dashboard/page.tsx`, replace the course-card `<Link>` block (lines 29-35) with:

```tsx
          {courses.map((course) => (
            <div key={course.slug} className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
              <h3 className="font-semibold">{course.title.he}</h3>
              <div className="mt-3 flex gap-3">
                <Link
                  href={`/learn/${course.slug}`}
                  className="rounded-lg bg-white px-4 py-2 text-sm font-medium text-zinc-900"
                >
                  המשך ללמוד
                </Link>
                <Link
                  href={`/courses/${course.slug}`}
                  className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-300"
                >
                  פרטי הקורס
                </Link>
              </div>
            </div>
          ))}
```

- [ ] **Step 6: Full verification**

Run: `npm test` then `npm run build`
Expected: tests PASS, build succeeds.

- [ ] **Step 7: Commit**

```bash
git add src/app/learn src/components/chat src/app/dashboard/page.tsx tests/message-bubble.test.tsx tests/chat-panel.test.tsx
git commit -m "feat: /learn chat page with streaming panel, onboarding, dashboard entry"
```

---

### Task 7: Content expansion — agents course

**Files:**
- Modify: `content/courses/build-ai-agents.json`
- Modify: `tests/content-real.test.ts` (deliberate pin update)

**Interfaces:**
- Consumes: `courseSchema` rules (`src/lib/content/schema.ts`): concept needs `mcqs` min 1 (write 3 per concept — teacher rule is a 3–5 bank); `correctIndex < options.length`; options 3–5.
- Produces: unit 1 grown to 5 concepts, new unit 2 with 5 concepts. Course stays the only live course.

**Content rules (parent spec §4/§5 — the reviewer gates on these):**
- Source: the loop-engineering KB (`~/Desktop/loop-engineering/`: `primitives.md`, `combinators.md`, `recipes.md`, `module-7-production-ai.md`, `case-studies.md`). **Remake-not-lift:** ideas/structure may come from the KB; every sentence is written fresh for this course. No verbatim sentences.
- `teachingNotes` = the hallucination fence: 3–6 sentences of plain Hebrew, English technical terms kept in English, each note self-contained (the tutor may ONLY teach these facts).
- **Never quiz an untaught term:** notes for concept N may use only terms introduced in concepts ≤ N (across both units, in order).
- MCQs: clean cold stems (no answer or heavy hint baked in), plain-Hebrew phrasing, plausible distractors (wrong-but-tempting, not silly), 4 options each, `why` = one line explaining the right answer. This is NOT a cert-prep course — no exam-style phrasing.
- Estimated minutes: unit 1 stays 40 → set to 60 (5 concepts now); unit 2 = 60.

- [ ] **Step 1: Extend the content**

Edit `content/courses/build-ai-agents.json`. Keep the existing 2 concepts of unit 1 EXACTLY as they are, set unit 1 `"estimatedMinutes": 60`, and append 3 concepts to unit 1 with these ids/titles/fact-briefs (write the Hebrew notes + 3 MCQs each from the briefs, following the content rules above):

1. `"tools-function-calling"` — «כלים (Tools): הידיים של הסוכן» — facts to cover: a tool is a function the model can request to run (function calling); the model never runs code itself — it emits a structured request (tool name + arguments), the harness executes and returns the result as the observation; tool definitions (name, description, parameters) are how the model knows what it can do; good descriptions matter more than clever prompts.
2. `"context-window"` — «חלון ההקשר: הזיכרון של הסוכן» — facts: the context window is everything the model sees in one call (instructions, history, tool results); it is finite — long sessions must drop or summarize old content; the agent has no memory between calls except what is put back into the context; persistent memory = writing to files/DB and re-reading later.
3. `"guardrails-stop"` — «מעקות בטיחות ותנאי עצירה» — facts: an agent loop needs an explicit stop condition (goal reached, max steps, budget) or it can run forever; guardrails limit what tools may do (allowed paths, spend caps, confirmation for destructive actions); trust grows with verification — checking outputs, not hoping.

Then append unit 2:

```json
{
  "id": "loops-that-work",
  "title": "לולאות שאפשר לסמוך עליהן",
  "goal": "אחרי היחידה הזו תוכלו להרכיב לולאת סוכן אמינה: יוצר ובודק נפרדים, פירוק לעבודות קטנות, ניסיון חוזר עם משוב, ותקציב שעוצר הכול בזמן.",
  "estimatedMinutes": 60,
  "concepts": [ ...5 concepts, ids and briefs below... ]
}
```

Unit 2 concepts (same authoring rules):

1. `"generate-verify"` — «יוצר ובודק: ההפרדה החשובה ביותר» — facts: one model call generates, a separate call verifies; the same context that produced a mistake will approve it, so verification must not share the generator's context; this single pattern is the base of most reliable AI systems.
2. `"fresh-context-verifier"` — «בודק בהקשר נקי» — facts: a verifier that saw the whole conversation inherits its biases; a fresh-context verifier gets only the artifact + the criteria, like an external examiner; costs one extra call, catches what the author cannot see. (This is exactly how this course's own unit exams work — the examiner never sees chat history; say so as the analogy.)
3. `"decompose-parallel"` — «פירוק והקבלה: הרבה עבודות קטנות» — facts: big tasks fail as one giant prompt; decomposing into small independent subtasks lets each run in a clean context and in parallel; results merge afterwards; smaller context per task = fewer mistakes.
4. `"retry-with-feedback"` — «ניסיון חוזר עם משוב» — facts: a failed attempt + the reason it failed is a better prompt than the original; loop: try → check → feed the failure back → try again; bounded retries (2–3), not infinite; if it still fails, escalate to a human.
5. `"budgets-and-stop"` — «תקציב, עצירה ומדידה» — facts: production loops need a cost governor (token/money budget per run); when the budget runs out the loop stops gracefully and reports; measure cost and success rate per run — a loop you don't measure will surprise you.

- [ ] **Step 2: Run the content gate — expect the pin to fail**

Run: `npm test -- content-real`
Expected: FAIL — the pin still says 1 unit.

- [ ] **Step 3: Update the pin deliberately**

In `tests/content-real.test.ts`, replace the last assertion of the existing test and extend it:

```ts
    expect(live[0].units.length).toBe(2);
    expect(live[0].units.map((u) => u.concepts.length)).toEqual([5, 5]);
    expect(live[0].units[1].id).toBe("loops-that-work");
```

- [ ] **Step 4: Validate**

Run: `npm test` then `npm run build`
Expected: all PASS (schema gates the JSON), build succeeds.

- [ ] **Step 5: Commit**

```bash
git add content/courses/build-ai-agents.json tests/content-real.test.ts
git commit -m "content: agents course — unit 1 to 5 concepts, new unit 2 (reliable loops)"
```

---

### Task 8: Whole-branch verification + browser QA

**Files:**
- No new source files. Modify only if QA finds bugs (each fix = its own commit).
- Modify: `README.md` (Phase 2B section)

- [ ] **Step 1: Full gates**

Run: `npm test` and `npm run build`
Expected: every suite green; production build succeeds.

- [ ] **Step 2: Real-model smoke (uses live keys — sanctioned)**

Run: `npm run smoke:tutor`
Expected: Hebrew teaching text ending with the quiz offer; `SMOKE OK`.

- [ ] **Step 3: Browser QA (house rule — real browser, screenshots of end state)**

Start `npm run dev`, then drive with gstack-browse as a pre-created QA user (sign-UP is bot-blocked headless; this user already exists):

1. Sign in → `/dashboard` → «המשך ללמוד» on the agents course → lands on `/learn/build-ai-agents`.
2. First visit: background form appears → type «מסעדנות» → «מתחילים» → tutor streams a first teaching message ending with «שאלות, או שנעבור לבדיקה?».
3. Send «מוכן» → MCQ appears (numbered options). Send «2» (or the correct number) → score-first review line + next teaching message.
4. Answer wrongly once → score 0 line + re-explanation + the SAME MCQ again.
5. Screenshot the final state; verify RTL layout, English terms render LTR (`dir="auto"`), input disabled while streaming.
6. DB spot-check (read-only): `ChatMessage` rows exist in display order; `ChatSession.state` phase matches the UI; `ConceptProgress` row for the passed concept.
7. Cap check without burning 200 messages: restart dev with `TUTOR_DAILY_CAP=1` in the environment → send one message → next message gets exactly «הגעת למגבלה היומית — נתראה מחר!». Remove the override afterwards.

Evidence: paste the click path + screenshots into the task report. **Note:** this uses the shared live Neon DB — QA rows for the QA user are fine to leave; do not delete anything.

- [ ] **Step 4: README**

Append to `README.md`:

```markdown
## Tutor routes + chat UI (Phase 2B)

- Turn API: `POST /api/tutor/turn` — SSE stream (`delta`/`done`/`error` events);
  all session logic in `src/lib/tutor-turn.ts` (engine via `handleTurn` only).
- Chat page: `/learn/[courseSlug]` (Clerk-protected; enrollment + unit gates
  are server-side). Onboarding asks the student's background once (skippable).
- Daily cap: `TUTOR_DAILY_CAP` student messages/day (default 200), resets at
  Israel midnight, counts only user-sent messages.
- Warm-ups: returning after >24h triggers a recap + up to 2 warm-up MCQs
  (debt-first) before the lesson resumes.
```

- [ ] **Step 5: Commit + hand over**

```bash
git add README.md
git commit -m "docs: Phase 2B README section"
git push -u origin feat/phase2b-routes-chat
```

Then STOP. Next steps happen with Gal, in order: (1) he QAs the flow himself in a real browser, (2) the **design pass — his feel gate** — on the working app, (3) final whole-branch review, (4) merge. Do NOT merge or open a PR before the design pass verdict.

---

## Self-Review Notes

- **Spec coverage:** turn route pipeline order (§2: auth→enroll→unit-gate→cap→session→recap→handleTurn→transactional persist) ✓ Tasks 4-5; streaming via tee, engine untouched (§4) ✓ Task 2+5; warm-up FSM delivery + mid-exam consent (§3) ✓ Task 1 (consent handled explicitly instead of passing exam into the fallback — passing it would let consent RESTART the exam; plan deviates from the spec's one-line suggestion for a correctness reason, documented in Task 1); chat page/onboarding/dashboard (§5) ✓ Task 6; content expansion (§6) ✓ Task 7; error handling (§7) ✓ persist-only-on-success + SSE error event + parseState fallback; testing & QA (§8) ✓ per-task tests + Task 8; cap 200/copy/env/Israel-midnight (§2.4) ✓ Task 3 with exact-copy test.
- **Type consistency:** `beginRecap` (Task 1) consumed by Task 4 with the same signature; `makeStreamingGen(modelId, onDelta)` (Task 2) used in Task 5; `TurnOutcome`/`TurnDb`/`turnBodySchema` (Task 4) consumed in Task 5; `persistTurn(db, sessionId, userMessage, replies, state, now)` identical in Tasks 3/5; `getOrCreateUser` returns `{ id, background }` (Task 3) used in Tasks 5/6; SSE event contract identical in Tasks 5/6 (`delta`/`done`/`error`, `done.replies: string[]`, `done.phase: string`).
- **Known accepted risks (documented, not bugs):** optimistic user bubble is lost on turn failure (student retypes); examiner review runs on the tutor model (single-gen deps — bake-off phase revisits); warm-up MCQ is always `mcqs[0]` of the queued concept; no per-session in-flight lock beyond the disabled input.
- **Placeholder scan:** Task 7 uses fact-briefs (content authoring from the KB is the task's deliverable; briefs list the exact facts to cover and the reviewer gates on the content rules) — everything else is complete code.
