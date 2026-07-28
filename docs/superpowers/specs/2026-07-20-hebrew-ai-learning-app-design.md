# Hebrew AI Learning App — Design Spec

**Date:** 2026-07-20
**Status:** Approved in brainstorming session (pending final review)
**Working name:** "AI Academy" — placeholder; real name TBD before landing page.

## 1. What this is

A Hebrew-first web app where an AI tutor teaches AI skills using The Teacher's verified
learning loop (teach → MCQ check → cold exam → gate). Coursera-style catalog, but no
videos — the product is the tutor. Real business (B2C, Israel), launched free while
validating, subscription added later.

**Why it can win:** nobody serves Hebrew-speaking AI learners well; personalized
AI tutoring with verified progression is something video platforms structurally can't do;
and the teaching method is already proven daily on the founder.

## 2. Business model

- **Launch: everything free.** No billing code in v1. Validation gates (see §10) decide
  when payment turns on.
- **Later: free taste + subscription.** First unit of every course free, monthly
  subscription unlocks all (Coursera-Plus style). Data model reserves a `Subscription`
  slot so no rework.
- **BYO API key = the permanent free tier (committed, post-tutor-loop phase):** users
  may supply their own model API key (encrypted at rest, never logged, never sent to
  the client); their usage bills their provider directly and the app stays free for
  them forever. This makes "free product" an honest permanent marketing claim even
  after subscriptions exist — the subscription is "we handle the AI for you".
  Supported providers = whichever the bake-off puts in production. Ships after the
  tutor loop works, at or before the billing phase.
- Notify-me buttons on coming-soon courses are the demand meter for what to build next.

## 3. Catalog

| Shelf | Course | Launch status |
|---|---|---|
| יסודות (Basics) | AI basics | live |
| יסודות (Basics) | Python for AI | live |
| מעשי (Applied) | Build AI agents end-to-end | live |
| הסמכות (Cert prep) | NCP-AAI prep | live |
| — | RAG deep-dive, prompting, more | "בקרוב" + notify-me |

- Every course card/page shows **estimated hours to complete** (summed from per-unit
  estimates; replaced by real averages once data exists).
- **Python for AI** teaches only what AI work needs (syntax, functions, lists/dicts,
  pip+venv, calling APIs, reading errors, pandas/numpy taste). Exercises run in Google
  Colab; student pastes output back; tutor verifies and gates on it. In-browser code
  runner is a later feature.
- **Agents course** is seeded from the founder's loop-engineering curriculum
  (`~/Desktop/loop-engineering/`: primitives, combinators, recipes, module-7,
  case-studies, ai-learning-labs). Biggest head start; likely flagship seller.

## 4. The Teacher (global, single source of truth)

**Reference implementation: Gal's live `/teacher` skill** (`~/.claude/skills/teacher/
SKILL.md`). The app's teacher is a port of it — same rules, same feel — generalized
from "Gal" to "any student". One versioned config file defines the teacher for
**every course**; the eval suite (§11) tests parity with these rules. Edit once →
changes everywhere; versioned in git → rollback-able.

Ported rules (each earned by a real correction in /teacher's history):

- **Teach-forward:** a FULL real lesson per concept — step-by-step explanation
  with one concrete example, ending in one clean takeaway; never a 3-sentence
  summary that jumps to the quiz (owner rule 2026-07-21). Not Socratic drilling.
  **No analogies, no stories, direct plain explanations only** (owner decision
  2026-07-21; note: the explicit ban clause in the teacher rules is load-bearing —
  deletion-only was tried and the model added analogies on its own). **The app
  asks the student nothing personal and stores nothing about who they are** —
  age, occupation, background are none of its business.
- **ONE new named concept per teaching message.** Never front-load walls of content.
- **Teach and quiz in SEPARATE turns:** a teaching message ENDS with "שאלות, או מוכן
  לבדיקה?" — the MCQ comes only in the next turn, after the student's green light.
- **Never quiz an untaught term:** a term may not appear in a quiz stem unless it got
  its own teaching block and the student okayed moving on.
- **MCQ is the TEST format, not the teaching format:** teach properly first, then quiz,
  then an **explicit answer review after EVERY round** — the very next message, opening
  with the score ("**הציון שלך: X מתוך Y**"), then one plain line per question
  (picked → ✅/❌, right answer, one-line why). Table only as supplement.
- **Clean cold questions:** no answer or heavy hint baked into the stem; plausible
  distractors.
- **Plain-language stems:** technical terms stay (they're the content); the Hebrew
  around them stays simple. Exam-style phrasing ONLY in cert-prep courses, announced
  as such ("זה ניסוח בסגנון מבחן").
- **Warm-up retest on return:** session start after a gap = recap (§6) + 1-2 MCQs from
  the *stalest passed* concepts and any open debt. (This pulls a slice of spaced
  repetition into v1 — it's /teacher's boot flow and it works.)
- **Skipped/missed = logged debt, not a fight:** "מה הלאה?" → move on AND log the item;
  debt feeds future warm-ups. Wrong answer → re-explain differently, ask again.
- **Mastery gate at unit edges:** cold exam by the fresh-context examiner.
- **Hebrew-first voice**, English technical/exam terms kept in English; help students
  pronounce/phrase the English terms they'll need to say out loud.
- **Honest, no overclaiming; brief in chat.** Direct answers first.

Not ported (Gal-specific): his local file paths, PROGRESS.md, lab venv rules, resume/IP
guardrails — the app has its own DB-backed equivalents (ConceptProgress, debt items).

## 5. Course content model

Courses are JSON files in the repo (no CMS). Loaded at build time.

```
Course: title (he+en), shelf, status (live|coming_soon), description, estimatedHours
└── Units (4-8): goal sentence, estimatedMinutes, exam spec (concepts covered, pass threshold)
    └── Concepts (5-10): teaching notes (the facts the tutor may teach — hallucination fence),
        MCQ bank (3-5 per concept, following teacher MCQ rules),
        optional mission (external-tool exercise — see below),
        optional media (diagram/image; video supported by the schema but none produced for launch)
```

- The tutor explains in its own Hebrew words but **only from teaching notes** — it never
  teaches from raw model memory.
- **Visual aids:** the content pipeline generates diagrams (SVG/Mermaid → rendered)
  alongside teaching notes; the tutor shows a concept's media inline in the chat at the
  right moment. Reviewed like any content.
- **Missions (hands-on work in external tools — Colab, Langflow, LangSmith, CLIs):**
  a concept may carry `mission { tool, task, evidencePrompt, verificationNotes }`.
  Flow: teach the concept (with our annotated walkthrough images) → tutor sends the
  student into the real tool with a small concrete task → student pastes back
  **evidence** (Colab cell output, Langflow's exported flow JSON, trace stats, CLI
  output) → tutor verifies the evidence against `verificationNotes` and **gates on
  verified evidence, not self-report** (server-side, like every gate). The Python
  course's Colab exercises are one case of this. v2: screenshot upload verified by a
  vision model for tools with nothing paste-able.
- Content pipeline: agent drafts teaching notes + MCQs + diagrams from the
  loop-engineering KB and current web research; founder + Claude review in Claude Code
  before merge. Git reviews every content change. **Content sourcing rule:** external
  videos/courses may supply ideas, topic order, teaching structure, and diagram
  *concepts* (we redraw them in our own design — needed for Hebrew/RTL anyway);
  all words and all pixels are regenerated ourselves — no verbatim sentences (or
  near-1:1 translations), no traced artwork, no lifted frames/recordings.
- **Determinism as a recurring theme (owner decision 2026-07-22):** every course carries
  a **named concept** on deterministic code vs model-generated output, taught with
  explicit emphasis (להדגיש) on why it matters in AI systems. Later units include
  callback MCQs ("איזה חלק כאן דטרמיניסטי?"). The warm-up system resurfaces it like any
  passed concept. NOT repeated inside every lesson — that would break the
  one-concept-per-message and «עד 120 מילים» rules. First implemented in the agents
  course (`deterministic-vs-generated`, unit 1).

## 6. The tutor loop (server-side)

1. Student message → **intent router** classifies: MCQ answer / question / confused /
   off-topic.
2. Path per intent: grade → advance or re-teach; answer from teaching notes; re-explain;
   gentle redirect.
3. **Server decides all gates.** Client cannot skip ahead (same rule as Dobidy's
   server-side free-tier gate).
4. **Unit exam:** separate examiner agent, fresh context — gets only the question bank +
   student answers, never chat history. Verdict writes `UnitExamResult`; pass unlocks
   next unit; fail → tutor reviews missed concepts.
5. **Welcome-back recap:** returning after >24h gap → first tutor message is a recap
   built from teaching notes of *passed* concepts (not from re-reading chat history —
   fast + cheap). Scales with gap: 1 day ≈ two sentences; 2 weeks ≈ fuller refresh + one
   warm-up MCQ. (v2 idea, not in launch: spaced repetition resurfacing old concepts.)
6. All model calls stream to the browser.

## 7. Models (bake-off-decided; owner rule: no Fable in the app's API)

> **Owner decision 2026-07-22: the pre-launch bake-off is CANCELLED.** One
> smart model teaches — Sonnet 5 (the live default) stays. Reasoning: the
> long-run cost plan is the answer shelf (save + reuse teacher answers, see
> `2026-07-22-answer-shelf-post-launch-idea.md`), which makes the teacher
> model's per-call price irrelevant; testing generators is wasted money/time.
> Model tests, if ever, target the small models (router, answer-picker) when
> the shelf is built. The table below is kept as historical context; the
> no-Fable owner rule stands.

**Owner decision (2026-07-20):** Claude Fable 5 is NOT used by the app's API at any
role. Fable contributes through Claude Code sessions only (curriculum authoring,
teacher design, eval design) — highest leverage, zero app cost.

| Role | Development default | Launch model decided by |
|---|---|---|
| Tutor | Claude Sonnet 5 | **Blind Hebrew bake-off:** Sonnet 5 vs GPT-5.6 Terra vs GPT-5.6 Sol vs Kimi K3 vs GLM-5.2 (non-China host only) |
| Examiner | Claude Sonnet 5 | Same bake-off family; structured-output verdicts vs known answer key |
| Intent router | Claude Haiku 4.5 | Haiku 4.5 vs GPT-5.6 Luna mini-bake-off |
| Recap | Same as tutor | Same voice as tutor, always |
| Eval judges | Opus 4.8 **+** GPT-5.6 Sol (dual) | Fixed — two vendors so neither judges its own family alone |
| Eval student sim | Claude Haiku 4.5 | Optionally local Qwen on the 5090 later (background job, cost saver — see §13) |

- **Model choice is eval-decided, not brand-decided.** The bake-off runs scripted Hebrew
  teaching sessions, judged blind by the dual judges, before launch; re-run before
  payment turns on with LangSmith cost-per-learning-hour data so the founder decides
  the cost/quality trade with real numbers.
- Pricing context (2026-07): Sonnet 5 $3/$15 (intro $2/$10 → 2026-08-31); GPT-5.6
  Sol $5/$30, Terra $2.50/$15, Luna $1/$6; Kimi K3 $3/$15 (no cost win); GLM-5.2
  $1.40/$4.40 but first-party API routes data through China (Entity-List vendor) —
  only usable via non-China hosts. No published Hebrew benchmarks for Kimi/GLM.
- All calls go through the Vercel AI SDK → models are config, not architecture.

## 8. Tech architecture

- **Stack:** Next.js + React + Tailwind (RTL Hebrew UI; inline LTR for code/English
  terms), Clerk (auth), Prisma + Postgres, Vercel AI SDK (tutor loop), LangSmith
  (tracing + evals), Vitest (tests).
- **Hosting (decided 2026-07-20): launch on the existing Vercel Pro team** (second
  project = ₪0 additional fixed cost). Owner rule: **no fixed monthly spend before
  there are users** — Neon Postgres free tier, Clerk free tier (10k MAU), LangSmith
  free tier; every cost after that is usage-caused. The app stays **portable**
  (containerized standard Next.js, no Vercel-only services, S3-compatible storage if
  ever needed) so moving to a flat-price VPS is a one-day job when real traffic makes
  flat pricing cheaper than usage pricing. NOT the home 5090 machine as web server
  (residential uptime/security).
- **Data model (Prisma):** `User` (Clerk; the dormant `background` column is
  unused — personalization was removed 2026-07-21, drop it in a future
  migration), `Enrollment`, `ConceptProgress` (passed/failed, attempts,
  lastReviewedAt — drives stalest-first warm-ups), `DebtItem` (skipped/missed concepts
  feeding warm-ups), `UnitExamResult`, `ChatSession` (per unit, last-active timestamp
  for recap), `NotifyRequest`, `Subscription` (reserved, unused in v1).
- **LangSmith:** traces every tutor turn / grade / examiner run; runs the pre-deploy
  eval suite; shows cost per student per unit. Caveat for privacy policy: traces include
  student chat text.
- **Cost control:** generous per-user daily message cap (invisible to normal learners,
  stops abuse); short prompts via teaching notes; prompt caching (teacher config + unit
  notes are identical across a session's messages → cached at ~10% input price).

## 9. Build order (each step usable on its own)

1. Platform skeleton — Hebrew RTL app, Clerk, catalog from course files, dashboard.
2. Tutor loop + examiner + intent router + recap, wired to LangSmith, with **one course:
   Build AI agents end-to-end** (best seed content; founder is QA-user #1).
3. Remaining 3 courses through the content pipeline.
4. Polish — time-to-complete, notify-me, streaks, landing page, **one ~10-min intro
   video per course** (4 total; production method decided then — screen recording +
   voice, or AI avatar/VO; each doubles as a marketing asset). **Video language:
   fully Hebrew** (owner decision 2026-07-28, replacing the earlier English+subtitles
   plan). Production path: NotebookLM Video Overviews from a purpose-built intro
   source doc (content-as-content, no meta instructions) + a short steering prompt;
   NotebookLM watermark accepted. Intro length target ~3-4 min (not 10).

Payment (LemonSqueezy or other) is a separate later phase, triggered by validation gates.

## 10. Success criteria / validation gates

- **Learning proof:** ≥30% of signups finish the first free unit.
- **Retention proof:** students return for a second session (recap flow works).
- **Demand signal:** notify-me counts rank the next course to write.
- **Payment trigger:** meaningful cohort finishing whole courses → design pricing with
  real cost data (LangSmith) and turn on billing.
- The Autopilot lesson applies: no big catalog expansion before these gates pass.

## 11. Testing & evals

- **Unit tests (Vitest):** gates, progress, exam thresholds, recap trigger logic,
  notify-me.
- **Eval suite (LangSmith, blocks teacher-config deploys):** scripted student
  conversations — wrong answers, confused student, off-topic, Hebrew edge cases
  (gender/definiteness), gap-return recap. Teacher must follow all §4 rules. Judges =
  Opus 4.8 + GPT-5.6 Sol (dual, per §7); student sim = Haiku 4.5.
- **Founder as student #1:** real NCP-AAI prep through the app once that course lands.
  (Bonus: building the observability/eval/routing layers is itself NCP-AAI study
  material.)

## 12. Explicitly out of scope for v1

Billing/payment, in-browser code runner, spaced repetition, mobile app store presence,
CMS/instructor tooling, marketplace, English UI, per-concept videos (schema supports
media, but no inline video production for launch).

## 13. Open items

- **Name + domain** — decide before landing page.
- **5090 as background worker (optional, unexplored):** local Qwen for eval student
  sims and content-pipeline first drafts — API cost saver with zero product risk.
  Never for serving students (one GPU, unproven Hebrew).
- **Langflow** — rejected for production (second source of truth); fine as personal
  sketchpad.
