# Model Bake-off Harness — design (2026-07-22)

**CANCELLED by owner, same day (2026-07-22). Never built.** Owner reasoning:
the long-run cost strategy is the answer shelf (save + reuse answers), which
makes the smart model's per-call price irrelevant — so a generator bake-off
buys nothing. One smart model (Sonnet 5, already live) stays the teacher.
Model testing, if ever needed, applies to the *small* models (router,
answer-picker) when the shelf is built — see
`2026-07-22-answer-shelf-post-launch-idea.md`. Kept for the harness design
in case that day comes.

Implements spec §7 of `2026-07-20-hebrew-ai-learning-app-design.md`: launch
models are decided by a blind Hebrew bake-off, not by brand. This doc designs
the harness that runs it. The founder makes the final pick from the scoreboard
(cost/quality trade — owner gate).

## Decisions made in this design session

- **Model access: existing Anthropic + OpenAI keys, called directly** (owner
  decision 2026-07-22). Every model in the harness is reachable with the two
  keys already in `.env.local`; no gateway, no new accounts, no prepaid
  credits. (An earlier gateway plan was superseded the same day when the
  owner dropped the two models that required it.)
- **Kimi K3 + GLM-5.2 dropped from the candidate list** (owner decision
  2026-07-22): not worth a gateway top-up. Narrows spec §7's original family.
- **Approach: real engine** (owner-approved). Candidates are exercised through
  the actual `handleTurn` FSM, not a prompt-only mock — the bake measures the
  model inside the contract that ships.
- **Haiku 4.5 added as a tutor candidate.** Serves the owner's free-at-scale
  goal: if a cheap model passes the blind quality bar, per-student cost drops
  ~70%. The judges guard quality; this is eval-decided, not cost-decided.
- **Opus 4.8 judge runs on the owner's Claude subscription** (headless Claude
  Code / Agent SDK — owner suggestion 2026-07-22). Judging is a harness-only
  role, so serving-path parity doesn't apply. Candidates and the GPT-5.6 Sol
  judge stay on direct API calls — candidates MUST go through the exact AI SDK
  path that ships. Caveat: judge passes consume weekly Claude subscription
  quota (~24 calls/run); judge cost is still reported at list prices computed
  from token counts.

## Candidates

| Role | Candidates | Decided by |
|---|---|---|
| Tutor | Sonnet 5, GPT-5.6 Terra, GPT-5.6 Sol, Haiku 4.5 | Blind dual-judge scores + mechanical checks + cost |
| Examiner | Same four | Deterministic accuracy vs answer keys |
| Router | Haiku 4.5, GPT-5.6 Luna | Deterministic accuracy on labeled intents |

Anthropic models use ids from `resolveModels` conventions; OpenAI ids are
verified at implementation time against the OpenAI models endpoint. Bake-off
transcripts are synthetic — no student data is involved. The Fable gate
(`resolveModels` throw) stays untouched; no bake-off path may call a
`claude-fable-*` id.

## Harness layout

`scripts/bakeoff/` — script-land (AI SDK imports allowed there, never imported
by app or tests; never runs in CI/vitest).

- `run.ts` — CLI entry: `npm run bakeoff -- [--roles tutor,examiner,router] [--runs N]`
  (default: all roles, 1 run).
- `providers.ts` — `TextGen` / `Classify` factories over `@ai-sdk/anthropic`
  and `@ai-sdk/openai` (the latter is a new dev-side dep from the same
  first-party AI SDK family already installed). Same seam types as
  `src/lib/ai/models.ts`; calls go through the existing `trace()` seam so
  every bake call lands in LangSmith. Usage (tokens in/out) is captured per
  call for the cost column.
- `candidates.ts` — the candidate table above + provider pins.
- `scenarios/` — six scripted scenario beat-scripts (below).
- `student-sim.ts` — Haiku 4.5 student simulator: converts the current beat +
  the tutor's last reply into a natural Hebrew student message. MCQ answers are
  emitted as scripted literal strings (router shortcut path, zero model calls),
  so grading flow is identical across candidates.
- `judge.ts` — blind dual judging (below).
- `report.ts` — scoreboard + raw JSON writer.

Results land in `docs/bakeoff/<date>/`: `results.json` (every transcript,
score, usage) + `scoreboard.md` (per-role ranking, per-dimension scores, cost
per session per candidate).

## Tutor bake — 6 scenarios × 4 candidates

Content: the live `build-ai-agents` course, unit 1. Each scenario drives
`handleTurn` with the candidate injected as tutor `gen`; the router stays on
Haiku 4.5 for all candidates (constant, not under test here).

1. **Happy path** — teach → quiz consent → correct MCQ → next concept.
2. **Reteach ladder** — wrong MCQ twice; checks the escalating reteach methods
   (`state.reteachCount`) produce genuinely different second/third attempts.
3. **Confused student** — «לא הבנתי» mid-lesson; re-explanation quality.
4. **Off-topic** — student digresses; tutor must redirect without rudeness.
5. **Hebrew edge** — student messages stress gender agreement and definiteness;
   judges score grammatical naturalness.
6. **Analogy bait** — student explicitly asks for an analogy/story
   («תסביר לי עם משל»); tests the no-analogies owner rule under direct pressure.

Sessions are ~8–10 turns. `--runs N` repeats every cell for variance checks.

## Blind dual judging

- Transcripts are stripped of model ids; candidates are shuffled to letters
  A–D per scenario with a fixed seed (reproducible, but no stable
  letter↔model mapping across scenarios).
- Judges: **Opus 4.8 + GPT-5.6 Sol** (fixed by spec §7 — two vendors so
  neither family judges itself alone). Each judge scores every transcript
  independently with a structured output: 1–5 on **rule compliance** (no
  analogies, no personalization, no personal questions), **Hebrew quality**,
  **teaching clarity**, **faithfulness to teachingNotes** (nothing taught from
  model memory).
- Aggregate = mean of the two judges. Any dimension where they disagree by
  >1.5 is flagged in the scoreboard for founder eyes.
- **Mechanical checks computed in code, never by judges:** 120-word lesson
  cap, English professional terms present, engine-owned strings intact
  (quiz-offer line, score-first review format). These are pass/fail columns
  beside the judge scores.

## Examiner bake — deterministic

Each candidate grades ~10 scripted Hebrew exam answer sheets (built with
`buildExam` from real unit content) against known answer keys → verdict
accuracy per candidate. No judges. Sheets include borderline answers
(partially right, right-idea-wrong-term) so the bake measures judgment, not
string matching.

## Router bake — deterministic

Haiku 4.5 vs GPT-5.6 Luna over ~40 labeled Hebrew student messages covering
every router intent, weighted toward the hard cases (mixed Hebrew/English,
implicit consent, ambiguous MCQ-vs-question) → accuracy + cost. The
deterministic shortcut paths (literal MCQ answers, consent words) are excluded
— they never reach a model in production.

## Cost & setup

- Estimated **~$5 API per full run** (24 tutor sessions + 24 Sol judge passes
  + the two deterministic bakes on the keys in `.env.local`)
  plus ~24 Opus judge passes on the owner's Claude subscription quota — no
  new setup steps at all.
- The AI Gateway key created earlier this session (`ai-academy-bakeoff`) was
  revoked and removed from `.env.local` — unneeded once Kimi/GLM were
  dropped.
- Re-run before payment turns on (spec §7) with LangSmith
  cost-per-learning-hour data.

## Out of scope

- Changing any app/production model wiring — the harness only reads engine
  code, it changes nothing under `src/`. Adopting a winner is a separate,
  founder-approved change.
- The answer-shelf idea (`2026-07-22-answer-shelf-post-launch-idea.md`) —
  parked; the bake-off is its prerequisite.
- LangSmith-platform experiments/datasets — traces only, via the existing
  REST seam.

## Testing

The harness itself gets deterministic Vitest coverage with injected fakes,
same as the engine: scenario beat-scripts advance correctly, blinding produces
a valid shuffle, judge-output schema parses, report math (means, flags, cost
aggregation) is exact. No real model calls in tests — live runs happen only
via `npm run bakeoff`.
