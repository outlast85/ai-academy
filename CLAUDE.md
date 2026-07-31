# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## What this is

AI Academy (working name): a Hebrew-first web app where an AI tutor teaches AI courses using a verified learning loop (teach → MCQ → cold exam → gate). The product spec is `docs/superpowers/specs/2026-07-20-hebrew-ai-learning-app-design.md` — it is the authoritative record of product decisions (catalog, teacher rules, model policy, business rules). Implementation plans live in `docs/superpowers/plans/`. Read the spec before changing product behavior.

## Commands

- `npm run dev` — dev server on port 3000 (needs `.env.local`)
- `npm test` — full Vitest suite; **no database or network needed** (all engine tests inject fakes)
- `npm test -- <pattern>` — single test file, e.g. `npm test -- tutor`
- `npm run build` — production build (also the content-validation gate)
- `npx prisma migrate dev --name <name>` / `validate` / `generate` — Prisma CLI reads env via `prisma.config.ts` (loads `.env.local`, falls back to `.env`)
- `npm run smoke:tutor` — **makes real paid model calls** (Anthropic); the only sanctioned way to exercise `src/lib/ai/gen.ts` for real. Not part of `npm test`.

`.env.local` holds live Neon + Clerk keys plus AI keys. Never print or commit it.

## Version drift traps (this repo's installed majors differ from training data)

- **Prisma 7:** datasource url lives in `prisma.config.ts`, not the schema. Generated client is at `src/generated/prisma` — import from `@/generated/prisma/client`, **never** `@prisma/client`. Postgres requires the `@prisma/adapter-pg` adapter (see `src/lib/db.ts`).
- **Next 16:** the middleware file convention is renamed — route protection lives in `src/proxy.ts`. `next.config.ts` has `outputFileTracingIncludes` for `content/courses/**`; deleting it breaks serverless deploys at runtime.
- **Clerk v7:** `SignedIn`/`SignedOut` are removed — use `<Show when="signed-in|signed-out">`. Localization is `heIL`.
- **ai v7:** the `system` option is deprecated — `gen.ts` passes `instructions:`.

## Architecture

**Content system (the hallucination fence).** Courses are JSON files in `content/courses/`, zod-validated by `src/lib/content/schema.ts` and loaded by `src/lib/content/load.ts`. Invalid content fails tests and the build — that is intentional; content is code. Rules enforced by schema: a `live` course needs ≥1 unit; every concept needs ≥1 MCQ. The tutor may teach **only** from a concept's `teachingNotes` — never from raw model memory. Authoring rules the schema can't enforce (reviewers gate on these): MCQ banks of 3–5 per concept, clean cold stems, 4 options of comparable length, plausible distractors, correct answers spread across indexes; never quiz a term taught later ("never quiz an untaught term"); **owner rule — every course carries a named determinism concept** (deterministic code vs model-generated output, taught with emphasis, callback MCQs in later units — spec §5; first instance: `deterministic-vs-generated` in the agents course). Append-only when adding MCQs to existing concepts — warm-up always shows `mcqs[0]`, and exam grading depends on option order/`correctIndex` stability.

**Engine (`src/lib/engine/`) — a pure state machine with injected models.** Model access exists only as two injected function types, `TextGen` and `Classify` (`src/lib/ai/models.ts`). The **only** file that imports the AI SDK is `src/lib/ai/gen.ts`; everything else receives fakes in tests, which is why the suite is deterministic. Every model call goes through the `trace()` seam (`src/lib/ai/trace.ts` — wired to LangSmith via plain REST, no SDK dep; env-gated on `LANGSMITH_API_KEY` so tests stay offline. Gotcha: the org-scoped key 403s without the `x-tenant-id` workspace header — `LANGSMITH_WORKSPACE_ID` in `.env.local`; key backup at `~/.langsmith-api-key`). Time is always a `now: Date` parameter — no `Date.now()` inside the engine.

- `teacher.ts` — the global teacher config (persona + teaching rules, `TEACHER_VERSION`, currently v11). **This is the most product-critical file in the repo.** Its Hebrew strings are final product copy pinned by tests; rule changes must bump the version and pass `tests/teacher.test.ts`. **Owner rules baked in — do not relitigate:** NO analogies/stories in any reply (the explicit ban clause is load-bearing — deletion-only was tried and the model analogized on its own); NO personalization or personal questions (the app knows nothing about the student; `User.background` is a dormant column); lessons capped at 120 words (the numeric cap is load-bearing, prose sizing failed); professional terms in English every time; reteach method ladder escalates per attempt (`state.reteachCount`).
- `router.ts` — intent classification with deterministic shortcuts (MCQ answers and consent words never cost a model call).
- `tutor.ts` — the turn FSM. It enforces the teacher contract *structurally*: MCQs are rendered and graded deterministically from the content bank; the engine (not the model) appends the quiz-offer string; score-first review messages are fixed formats. **Routes must drive sessions through `handleTurn` — calling `studentTurn` directly silently breaks unit exams — and must always pass `buildExam(unit)` output.**
- `examiner.ts` — fresh-context unit exams: deterministic grading against answer keys; the model sees only the exam Q&A summary, never chat history.
- `verifier.ts` — fresh-context mission-evidence verifier (spec `docs/superpowers/specs/2026-07-29-missions-engine-design.md`): sees ONLY the mission + the pasted evidence; evidence is fenced as data (delimiters + ignore-instructions rule — the injection fence is load-bearing); verdict parse is fail-closed (first token PASS or it fails). Must be called with a NON-streaming gen (`verifierGen` in `TutorDeps`) — the raw PASS/FAIL reply is not student-facing and must never stream to the preview bubble. A concept with `mission` gates advancement on verified evidence, server-side; skip («נמשיך») = debt, not a wall.
- `recap.ts` — welcome-back recap (>24h gap) built from *passed* concepts' notes, with a debt-first warm-up queue.
- `state.ts` — zod session-state (persisted as JSON on `ChatSession`); `parseState` falls back to `initialState()` on garbage.

**Effects pattern (server-authoritative gates).** Engine functions return `Effect[]`; `src/lib/progress.ts`'s `applyEffects` is the only DB writer for learning state. All DB-touching lib functions take a structurally-typed db parameter (see `UserDb`, `EnrollDb`, `ProgressDb`) so tests pass plain fake objects — follow this pattern for any new DB logic. Advancement decisions are made server-side only; nothing trusts client input beyond raw message text.

**Model policy.** Roles (`tutor`/`examiner`/`router`) resolve via `resolveModels` with env overrides (`TUTOR_MODEL` etc.). `claude-fable-*` is rejected with a throw — owner rule, do not remove. Launch models are decided by a blind Hebrew bake-off (spec §7), so treat current model ids as defaults, not decisions.

**Hebrew/RTL.** `<html lang="he" dir="rtl">`; English titles and code get the `.ltr` class (`globals.css`). Chat messages use `unicode-bidi: plaintext` so each line resolves its own direction (mixed Hebrew/English never scrambles). Keep `globals.css` minimal — unlayered CSS silently beats Tailwind's layered utilities (this bug shipped once).

**Design («הלוח» — owner-picked chalkboard).** Tokens live in `globals.css` `@theme` (`bg-board`, `text-chalk`, `bg-note`, `text-chalk-yellow`, ...) — use them, never raw hex. The chalk display font is `chalkTitle` from `src/lib/fonts.ts` (Amatic SC). Clerk is themed via `appearance.variables` in `layout.tsx` — **Clerk v7 names only** (`colorForeground`, `colorInput`, `colorMutedForeground`; the v6 names type-error in CI even when the local build cache stays quiet).

**Cost control.** `TUTOR_DAILY_CAP` student messages/user/day (default 200, Israel-midnight reset, DST-safe). A failed model call persists nothing and never counts against the cap.

## Testing conventions

Tests live in `tests/` (Vitest, jsdom, config in `vitest.config.ts` — only `tests/**` is picked up). Engine tests script conversations against fake `gen`/`classify` mocks and assert exact strings/state/effects. `tests/content-real.test.ts` pins the real catalog (currently 8 courses — 5 live with 4 units each, 3 zero-unit demand meters that must never be live — plus the agents unit map, which concepts carry missions, and that every media/introVideo path exists under `public/`) — update it deliberately when adding courses. `tests/setup.ts` carries a global `next/font/google` mock and RTL cleanup; extend the font mock if new Google fonts are imported.

## Operational notes

- Work happens on feature branches off `master`; each phase runs plan → task-by-task implementation with per-task review → final review → merge.
