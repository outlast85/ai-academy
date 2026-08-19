# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## What this is

AI Academy (working name): a Hebrew-first web app where an AI tutor teaches AI courses using a verified learning loop (teach → unit test → reteach misses → gate; course final, no gate — testing model v2, spec 2026-08-19). The product spec is `docs/superpowers/specs/2026-07-20-hebrew-ai-learning-app-design.md` — it is the authoritative record of product decisions (catalog, teacher rules, model policy, business rules). Implementation plans live in `docs/superpowers/plans/`. Read the spec before changing product behavior.

Catalog today: 16 courses — 5 live with 4 units each (agents, ai-basics, python-for-ai, reliable-ai, ncp-aai-prep; 103 concepts, missions, intro videos on all 5) plus 11 zero-unit `coming_soon` demand-meter cards that must never be live.

## Commands

- `npm run dev` — dev server on port 3000 (needs `.env.local`)
- `npm test` — full Vitest suite; **no database or network needed** (all engine tests inject fakes)
- `npm test -- <pattern>` — single test file, e.g. `npm test -- tutor`
- `npm run build` — production build (also the content-validation gate)
- `npx prisma migrate dev --name <name>` / `validate` / `generate` — Prisma CLI reads env via `prisma.config.ts` (loads `.env.local`, falls back to `.env`)
- `npm run smoke:tutor` — **makes real paid model calls** (Anthropic); the only sanctioned way to exercise `src/lib/ai/gen.ts` for real. Not part of `npm test`.

`.env.local` holds live Neon + Clerk keys plus AI keys. `.env.vercel` holds the Blob read-write token (pulled via `npx vercel env pull`). Never print or commit either.

## Version drift traps (this repo's installed majors differ from training data)

- **Prisma 7:** datasource url lives in `prisma.config.ts`, not the schema. Generated client is at `src/generated/prisma` — import from `@/generated/prisma/client`, **never** `@prisma/client`. Postgres requires the `@prisma/adapter-pg` adapter (see `src/lib/db.ts`).
- **Next 16:** the middleware file convention is renamed — route protection lives in `src/proxy.ts`. `next.config.ts` has `outputFileTracingIncludes` for `content/courses/**`; deleting it breaks serverless deploys at runtime.
- **Clerk v7:** `SignedIn`/`SignedOut` are removed — use `<Show when="signed-in|signed-out">`. Localization is `heIL`.
- **ai v7:** the `system` option is deprecated — `gen.ts` passes `instructions:`.

## Architecture

**Content system (the hallucination fence).** Courses are JSON files in `content/courses/`, zod-validated by `src/lib/content/schema.ts` and loaded by `src/lib/content/load.ts`. Invalid content fails tests and the build — that is intentional; content is code. Rules enforced by schema: a `live` course needs ≥1 unit; every concept needs ≥1 MCQ. The tutor may teach **only** from a concept's `teachingNotes` — never from raw model memory. Authoring rules the schema can't enforce (reviewers gate on these): MCQ banks of 3–5 per concept, clean cold stems, 4 options of comparable length, plausible distractors, correct answers spread across indexes and never systematically longest; never quiz a term taught later; **owner rule — every course carries a named determinism concept** (spec §5). **Owner rule (2026-08-05) — plain everyday Hebrew:** if a normal Israeli adult wouldn't know a word, it's the wrong word; no calques from English; a ~220-fix wording pass established this baseline — don't regress it. Professional terms stay in English with the Hebrew+(English) pairing. Append-only when adding MCQs to existing concepts — warm-up always shows `mcqs[0]`, and exam grading depends on option order/`correctIndex` stability.

**Videos live in Vercel Blob, not the repo.** Content JSON keeps stable `/videos/...` paths; `src/lib/videoUrl.ts` maps them to the Blob CDN at render time (course page intro player + chat `[[video:...]]` markers in `src/components/chat/MessageBubble.tsx`). `docs/superpowers/video-pipeline/blob-manifest.txt` is the existence guard — `tests/content-real.test.ts` fails on any `/videos/` path not in the manifest. Wiring a new video = upload (`npx vercel blob put <file> --pathname videos/... --allow-overwrite`, token via `BLOB_READ_WRITE_TOKEN` env from `.env.vercel`; the `--rw-token` flag is broken in the CLI) + append the pathname to the manifest + set the path in the course JSON. A concept has **one** `media` slot — a video replaces a diagram when both exist (unreferenced SVGs stay in `public/diagrams/`).

**Video production pipeline** (docs/superpowers/video-pipeline/): `PIPELINE.md` is the canonical NotebookLM recipe. `daily-batch.sh` runs every day at 10:23 via a systemd **user** timer (`aia-video-batch.timer`, `Persistent=true`) — it consumes `queue.tsv` (slug/notebook/source-id/kind), fires generations, gates voice pitch (female ≥165Hz) + duration, auto-re-rolls failures, and banks passes in `.superpowers/sdd/video-outbox/`. It is deterministic and offline-tested (`tests/test-daily-batch.sh` + `fake-notebooklm.sh` — run with `FIXDIR=<dir-with-fixture-mp4s>`). The judgment gate (frame-read of contact sheets, content faithfulness) happens in-session before the owner ever sees a video; owner nod gates wiring. Never claim a scheduled system works without showing the log of an unattended fire.

**Engine (`src/lib/engine/`) — a pure state machine with injected models.** Model access exists only as two injected function types, `TextGen` and `Classify` (`src/lib/ai/models.ts`). The **only** file that imports the AI SDK is `src/lib/ai/gen.ts`; everything else receives fakes in tests, which is why the suite is deterministic. Every model call goes through the `trace()` seam (`src/lib/ai/trace.ts` — LangSmith via plain REST, env-gated on `LANGSMITH_API_KEY`; the org-scoped key 403s without the `x-tenant-id` header — `LANGSMITH_WORKSPACE_ID`). Time is always a `now: Date` parameter — no `Date.now()` inside the engine.

- `teacher.ts` — the global teacher config (persona + teaching rules, `TEACHER_VERSION`, currently v15). **The most product-critical file in the repo.** Hebrew strings are final product copy pinned by tests; rule changes must bump the version and pass `tests/teacher.test.ts`. **Owner rules baked in — do not relitigate:** NO analogies/stories (the explicit ban clause is load-bearing); NO personalization or personal questions (the app knows nothing about the student); lessons ≈ 2-3 short paragraphs (owner rule) — enforced by an explicit 120-word cap (our device, not his number; load-bearing — prose sizing alone produced 4x lessons); professional terms in English every time; reteach ladder escalates per attempt; uniform masculine address (v14); **testing model v2 (v15, owner): NO per-concept checks — lessons end with a continue-hint (or their mission); unit test = one Q/concept at PASS_BAR 0.6 (content examPassThreshold is vestigial); misses retaught, no retest; below-bar retakes rotate the draw (state.examDraw); course final one Q/concept, score+reteach, NO gate, result under the "__course__" sentinel.**
- `router.ts` — intent classification with deterministic shortcuts (MCQ answers and consent words never cost a model call). «דלג»/«הלאה» skip forward (debt logged); unit exams gate unit advancement — there is no jump-to-unit navigation by design.
- `tutor.ts` — the turn FSM. MCQs are rendered and graded deterministically from the content bank; the engine (not the model) appends the quiz-offer string. **Routes must drive sessions through `handleTurn` — calling `studentTurn` directly silently breaks unit exams — and must always pass `buildExam(unit)` output.**
- `examiner.ts` — fresh-context unit exams: deterministic grading; the model sees only the exam Q&A summary, never chat history.
- `verifier.ts` — fresh-context mission-evidence verifier: sees ONLY the mission + pasted evidence; evidence is fenced as data (the injection fence is load-bearing); verdict parse is fail-closed. Must be called with the NON-streaming `verifierGen` — the raw PASS/FAIL reply must never stream to the preview bubble.
- `recap.ts` — welcome-back recap (>24h gap) from passed concepts' notes, debt-first warm-up queue.
- `state.ts` — zod session-state persisted on `ChatSession`; `parseState` falls back to `initialState()` on garbage.

**Effects pattern (server-authoritative gates).** Engine functions return `Effect[]`; `src/lib/progress.ts`'s `applyEffects` is the only DB writer for learning state. All DB-touching lib functions take a structurally-typed db parameter so tests pass plain fake objects — follow this pattern for any new DB logic. Advancement decisions are server-side only.

**Model policy.** Roles (`tutor`/`examiner`/`router`) resolve via `resolveModels` with env overrides. `claude-fable-*` is rejected with a throw — owner rule, do not remove.

**Hebrew/RTL.** `<html lang="he" dir="rtl">`; English titles and code get the `.ltr` class. Chat messages use `unicode-bidi: plaintext`. Keep `globals.css` minimal — unlayered CSS silently beats Tailwind's layered utilities (this bug shipped once).

**Design («הלוח» — owner-picked chalkboard).** Tokens live in `globals.css` `@theme` (`bg-board`, `text-chalk`, `bg-note`, ...) — use them, never raw hex. Chalk display font is `chalkTitle` from `src/lib/fonts.ts` (Amatic SC). Clerk is themed via `appearance.variables` in `layout.tsx` — **Clerk v7 names only** (`colorForeground`, `colorInput`, `colorMutedForeground`).

**Cost control.** `TUTOR_DAILY_CAP` student messages/user/day (default 200, Israel-midnight reset, DST-safe). A failed model call persists nothing and never counts against the cap.

## Testing conventions

Tests live in `tests/` (Vitest, jsdom; only `tests/**` is picked up). Engine tests script conversations against fake `gen`/`classify` mocks and assert exact strings/state/effects. Two suite-level guards to keep intact:
- `tests/content-real.test.ts` pins the real catalog (11 courses — 5 live with 4 units, 6 zero-unit demand meters that must never be live — the agents unit map, mission ids, diagram files under `public/`, and every `/videos/` path against the Blob manifest). Update it deliberately when adding courses.
- `tests/course-walkthrough.test.ts` drives **every live course through the real engine end-to-end** (teach → quiz → missions → exams) with fake models — it catches any content that can wedge the FSM. If it fails after a content edit, the content is wrong, not the test.

`tests/setup.ts` carries a global `next/font/google` mock and RTL cleanup; extend the font mock if new Google fonts are imported.

## Operational notes

- Verify content deploys by deployment SHA (Vercel API `meta.githubCommitSha`), then in a real browser — not by page grep.
- Work happens on feature branches off `master`; each phase runs plan → task-by-task implementation with per-task review → final review → merge.
