# AI Academy

A Hebrew-first AI tutor that builds itself. AI agents wrote the courses, the question
banks and the diagrams, and an automated pipeline produced the lesson videos. The app then
teaches each concept, tests the student, reteaches what they missed, and only then moves on.

**Status:** portfolio project, not actively developed. The UI and course content are in Hebrew.

## How it builds itself

- **Courses.** AI agents drafted every lesson's teaching notes and multiple-choice questions.
  A schema and the test suite reject bad content before it can ship, and the owner reviewed
  the Hebrew before each course went live.
- **Videos.** A scheduled daily job (`docs/superpowers/video-pipeline/`) takes a queue of
  lesson scripts, generates the videos with NotebookLM, checks each one automatically
  (narrator voice pitch, duration), re-generates the failures, and banks the passes. It
  produced 5 course intros and 72 lesson videos.
- **The app.** Built with Claude Code from written specs and plans, all kept in `docs/`.

## What's interesting here

- **The model teaches, code decides.** The tutor is a pure state machine
  (`src/lib/engine/`). Grading, gates and progress are deterministic and server-side.
- **Teaching is limited to written notes.** The tutor is instructed to teach only from each
  concept's `teachingNotes`, in course files validated by a schema at test and build time.
- **Independent checking.** Practical missions are verified by a separate model call that
  sees only the mission and the student's evidence, and fails closed.
- **Tests without AI calls.** Models are injected, so the suite walks every live course
  end to end with fakes: no network, no database.
- **Content:** 5 complete courses (103 concepts), plus a sixth that is built but unreleased.

**Stack:** Next.js 16, React, Tailwind, Clerk, Prisma 7 + Postgres, Vercel AI SDK (Claude),
LangSmith tracing, Vitest.

Full design spec: `docs/superpowers/specs/2026-07-20-hebrew-ai-learning-app-design.md`.
The other specs and plans in `docs/` are the working documents it was built from.

## Setup

1. `npm install`
2. Create a **new free Neon project** ("ai-academy") at https://neon.tech — never reuse
   another project's DATABASE_URL.
3. Create a **Clerk app** ("AI Academy", free tier) at https://dashboard.clerk.com.
4. `cp .env.example .env.local` and fill in the three values.
5. `npx prisma migrate dev --name init` (Prisma 7 — reads `prisma.config.ts`)
6. `npm run dev` → http://localhost:3000

## Commands

- `npm test` — Vitest suite (no DB needed)
- `npm run build` — production build
- `npx prisma studio` — inspect data

## Content

Courses live in `content/courses/*.json`, validated by `src/lib/content/schema.ts`.
Invalid files fail tests and the build. Only content from these files may be taught.
`next.config.ts` traces `content/courses/**` into the build output
(`outputFileTracingIncludes`) so deploys ship the JSON files.

## Tutor engine

- Engine code: `src/lib/engine/` — pure state machine, model access only via injected
  `TextGen`/`Classify` (production impls in `src/lib/ai/gen.ts`).
- The global teacher lives in `src/lib/engine/teacher.ts` (`TEACHER_VERSION`).
- Model roles + env overrides: `src/lib/ai/models.ts` (never `claude-fable-*`).
- Tracing: `src/lib/ai/trace.ts` — LangSmith via REST, env-gated on `LANGSMITH_API_KEY`
  (tests stay offline without it).
- Real-model smoke test: `npm run smoke:tutor` (needs `ANTHROPIC_API_KEY` in `.env.local`).
- Lesson/intro videos are served from Vercel Blob (`src/lib/videoUrl.ts`); production
  pipeline docs in `docs/superpowers/video-pipeline/PIPELINE.md`.

## Tutor routes + chat UI (Phase 2B)

- Turn API: `POST /api/tutor/turn` — SSE stream (`delta`/`done`/`error` events);
  all session logic in `src/lib/tutor-turn.ts` (engine via `handleTurn` only).
- Chat page: `/learn/[courseSlug]` (Clerk-protected; enrollment + unit gates
  are server-side). No onboarding questions — the app knows nothing personal
  about the student.
- Daily cap: `TUTOR_DAILY_CAP` student messages/day (default 200), resets at
  Israel midnight, counts only user-sent messages.
- Warm-ups: returning after >24h triggers a recap + up to 2 warm-up MCQs
  (debt-first) before the lesson resumes.
