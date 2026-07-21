# Phase 2B — Tutor Routes + Chat UI — Design Spec

**Date:** 2026-07-21
**Status:** Approved in brainstorming session (cap value + cap copy decided by owner)
**Parent spec:** `2026-07-20-hebrew-ai-learning-app-design.md` (authoritative for product rules)

## 1. What this phase delivers

The tutor engine (Phase 2A, merged) becomes a usable product: a signed-in, enrolled
student opens a chat page and is taught by the tutor through the full loop — teach →
MCQ → unit exam → gate — with welcome-back recap and warm-up MCQs on return. Ships
with expanded content for the live agents course.

**In scope:** tutor API route (streaming), RTL chat page + dashboard entry, recap +
warm-up delivery, onboarding background question, daily message cap, agents-course
content expansion, browser QA, design pass with Gal (final step — UI feel is his gate).

**Out of scope (per parent spec / phase plan):** LangSmith wiring (next phase — needs
owner signup; `trace()` stays no-op), model bake-off, missions & media display (no live
content uses them yet), streaks, billing, BYO keys, spaced repetition.

## 2. Turn route

`POST /api/tutor/turn` — the only mutating tutor endpoint. Body:
`{ courseSlug, start?: true, message?: string }`.

Pipeline, in order:

1. **Auth** — Clerk; resolve app `User`.
2. **Authorization** — must be enrolled in `courseSlug`; course must be `live`.
3. **Unit resolution (server-authoritative)** — current unit = first unit without a
   passing `UnitExamResult`. Unit N+1 is reachable only after unit N is passed. The
   client never chooses the unit.
4. **Daily cap** — count today's (Asia/Jerusalem midnight reset) persisted
   `ChatMessage` rows with `role="user"` across all of the user's sessions. If
   ≥ `TUTOR_DAILY_CAP` (env, default **200** — owner decision 2026-07-21), reply
   with the fixed line **«הגעת למגבלה היומית — נתראה מחר!»** and stop. Tutor replies
   never count; only messages the student sends.
5. **Session** — load or create `ChatSession` (`@@unique userId+courseSlug+unitId`);
   `parseState` the stored JSON (falls back safely on garbage).
6. **Recap on gap** — if `needsRecap(lastActiveAt, now)`: build recap via
   `buildRecap` (passed rows from `getUnitProgress`, open `DebtItem`s, `gapDays`),
   stream the recap reply, store its `warmupQueue` in state, set phase `"recap"`.
7. **Engine** — `start:true` → `startTurn` (or recap flow above); otherwise
   **`handleTurn(deps, ctx, buildExam(unit), state, message)`** — the 2A house rule:
   never `studentTurn` directly, always inject `buildExam` output. `ctx` carries
   `studentBackground` from `User.background`.
8. **Persist + effects** — in one transaction *after* the engine succeeds: append the
   user message + tutor replies to `ChatMessage` (engine "assistant" → DB `"tutor"`),
   save new state JSON, bump `lastActiveAt`, run `applyEffects` (the only learning-state
   writer). A failed model call persists nothing — the student just retries; the cap
   never charges for failures.

Time enters as `now: Date` from the route — the engine stays clock-free.

## 3. Warm-up delivery (small engine extension)

2A computes and stores `state.warmupQueue` (concept ids, debt-first) but nothing
consumes it; phase `"recap"` was reserved for this. 2B adds deterministic handling in
the tutor FSM: while phase is `"recap"` and the queue is non-empty, serve one MCQ from
the queued concept's bank, grade deterministically (score-first review line, same
teacher rules), emit effects (clear `DebtItem` / touch `lastReviewedAt`), pop the
queue; when empty, resume the normal phase for the session's position. Covered by new
engine tests with fake deps. `teacher.ts` rules/copy are untouched — no
`TEACHER_VERSION` bump.

Also fixed here (2A final-review known edge): a stray consent word mid-exam currently
shows the EXAM_OFFER text. Handled explicitly — consent mid-exam re-shows the current
exam question. (Passing `exam` into the fallback path instead would let a consent word
restart the exam and wipe its answers.)

## 4. Streaming

Parent spec §6.6: all model calls stream to the browser. The engine stays untouched —
streaming lives entirely at the seams:

- `gen.ts` gains `makeStreamingGen(modelId, onDelta)` using the AI SDK's `streamText`:
  same `TextGen` contract (resolves to the full string for the FSM), tees text deltas
  to `onDelta` as a side channel. Wrapped in `trace()` like `makeGen`.
- The route returns an SSE `ReadableStream`: delta events for model-generated text,
  whole-chunk events for deterministic replies (rendered MCQs, quiz offers, score
  reviews, cap line), a final `done` event carrying reply boundaries.
- Client renders deltas progressively; input is disabled while a turn is in flight
  (also our answer to concurrent-turn races — single-user sessions, accepted risk).

## 5. Chat page + onboarding

- **`/learn/[courseSlug]`** (protected in `src/proxy.ts`). Server component: auth →
  enrollment check (redirect to course page if not enrolled) → resolve current unit →
  load session history from DB (no extra API) → render the client chat panel.
- **History note:** the engine never reads chat history (prompts are built from
  content); `ChatMessage` exists purely so the UI can restore the conversation.
- **Onboarding (parent spec §4):** if `User.background` is null, the page shows a
  one-field ask before chat starts — «במה אתה עוסק? (כדי שההסברים ידברו בשפה שלך)» —
  saved via a small server action, then the first turn fires. Skippable; asked again
  next visit if skipped.
- **Empty session** → client immediately calls the turn route with `start:true` so the
  tutor speaks first (or recap, if returning).
- **UI:** RTL chat column, student/tutor bubbles, MCQ text rendered as-is (numbered
  options; student answers by typing a number — router shortcuts already handle this
  deterministically), `.ltr` class for English/code spans, streaming text, typing
  indicator, disabled-while-streaming input. Styling = clean minimal on the Phase 1
  look; the real look is decided in the design pass with Gal, which changes skin, not
  flow.
- **Dashboard:** each enrolled course card gains «המשך ללמוד» → `/learn/[slug]`.

## 6. Content expansion (agents course)

Grow `build-ai-agents.json` from 1 unit / 2 concepts to a real teaching arc: complete
unit 1 to ~5 concepts and add unit 2 (~5 concepts), seeded from the loop-engineering
KB (`~/Desktop/loop-engineering/`). Rules: remake-not-lift (no verbatim sentences, no
lifted artwork), teacher MCQ rules (clean cold stems, plausible distractors, 3–5 per
concept), Hebrew-first with English technical terms. Schema-validated (content is
code); `tests/content-real.test.ts` pins updated deliberately.

## 7. Error handling

- Model/stream failure mid-turn → SSE error event; client shows a short Hebrew retry
  line; nothing persisted (state, messages, cap all unaffected).
- Unauthorized / not enrolled / coming-soon course → 401/403 JSON; page redirects.
- Corrupt stored state → `parseState` fallback (already in 2A) restarts the unit
  safely.
- Cap reached → fixed cap line as a normal tutor reply (200 status), input stays
  usable tomorrow.

## 8. Testing & QA

- **Route tests (Vitest):** fake `TutorDeps` + structurally-typed fake db (house
  pattern) — auth/enrollment/unit-gate/cap/recap-trigger/persistence-ordering, cap
  boundary (199/200/201), Israel-midnight reset, failure-persists-nothing.
- **Engine tests:** warm-up consumption (debt-first, pop-to-empty, resume), mid-exam
  consent fix.
- **Component test:** chat panel renders history + streams a fake turn (jsdom).
- **Browser QA (house rule):** real flow via gstack-browse with the QA
  user — sign in → enroll → chat → answer MCQs → hit the exam — screenshots of the end
  state; verified click path handed to Gal.
- **Real-model smoke:** existing `npm run smoke:tutor` unchanged; one manual streamed
  turn in the browser against real models before the design pass.
- **Gates to merge:** all tests green, build green, browser QA passed, design pass
  with Gal done (his feel gate).

## 9. Build order inside the phase

1. Engine warm-up delivery + mid-exam fix (pure, test-first)
2. Streaming gen seam
3. Turn route (cap, gates, recap, persistence)
4. Chat page + onboarding + dashboard entry
5. Content expansion
6. Browser QA → fix → design pass with Gal → merge

Work on a feature branch off `master`; plan → task-by-task implementation with
per-task review → final review → merge (house process).
