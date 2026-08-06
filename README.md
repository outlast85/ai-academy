# AI Academy (working name)

Hebrew-first AI learning app — an AI tutor teaching with the verified Teacher loop.
Spec: `docs/superpowers/specs/2026-07-20-hebrew-ai-learning-app-design.md`.


## Deploys

Push to `master` → GitHub Actions runs the full test suite → only a green suite
deploys to Vercel production (`.github/workflows/deploy.yml`). Never deploy from
a local CLI.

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
