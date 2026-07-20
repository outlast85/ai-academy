# AI Academy (working name)

Hebrew-first AI learning app — an AI tutor teaching with the verified Teacher loop.
Spec: `docs/superpowers/specs/2026-07-20-hebrew-ai-learning-app-design.md`.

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
