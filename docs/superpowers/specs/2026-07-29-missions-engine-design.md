# Missions engine — design (2026-07-29)

Approved direction (owner, 2026-07-28): build the **planned, permanent** missions engine —
paste-back evidence as the durable core, with an image-ready verification seam. No throwaway
parts: text evidence stays the primary path forever; image evidence is an **additive** evidence
kind later, never a replacement. Mission content designs live in
`docs/superpowers/specs/2026-07-28-mission-bank.md`; product frame in the master spec §5.

## What a mission is

A concept may carry hands-on work in a real external tool (an AI chat tool, Colab, a CLI).
Flow: student passes the concept's MCQ → tutor presents the mission → student does it in the
real tool → pastes back **evidence** (real tool output, inside a fenced block) → a
**fresh-context verifier** grades the evidence against `verificationNotes` → the engine gates
on the verdict, server-side. Evidence over self-report, always.

## Content schema (zod, `src/lib/content/schema.ts`)

```ts
mission: {
  tool: string,               // where the work happens (Hebrew label, e.g. "כל כלי צ'אט AI")
  task: string,               // the concrete instructions, incl. the exact evidence format
  evidencePrompt: string,     // one-line reminder of what to paste back
  verificationNotes: string,  // the verifier's fence: what valid evidence must show
}
```

Optional on `concept`, like `media`. Authoring rules (mission bank): strict named evidence
format in a fenced block; independently checkable artifacts (real outputs, never the student's
account of them); tiered difficulty; task text obeys all teacher rules (plain Hebrew, no
analogies, English terms as-is).

## Evidence + verifier (the image-ready seam)

```ts
// src/lib/engine/verifier.ts — both the seam type and the verifier live here
type Evidence = { kind: "text"; content: string };   // image: additive union member later

verifyEvidence(deps: { gen: TextGen }, mission, evidence: Evidence)
  → { passed: boolean; feedback: string }
```

Fresh-context like the examiner: the model sees ONLY the mission (task + verificationNotes)
and the evidence — never chat history. Reply contract: first line `PASS` or `FAIL`, then short
Hebrew feedback. Parsing is deterministic and **fail-closed**: an unparseable reply grades as
FAIL (never a free pass). When image evidence lands, `verifyEvidence` grows a branch for
`kind: "image"`; the text branch is untouched.

## FSM (`tutor.ts` — new phase `"mission"`)

- Correct MCQ on a concept **with** a mission → effects `concept_passed` + `debt_cleared` as
  today, but instead of advancing: present the mission (deterministic template — tool, task,
  evidence reminder) and enter `phase: "mission"` with `missionAttempts: 0`.
- In mission phase:
  - **Evidence detection is deterministic-first:** a message containing a fenced block
    (```` ``` ````) is evidence. A long unfenced message (≥200 chars) is treated as an evidence
    attempt too (students forget fences). Everything else routes through the classifier.
  - Evidence → `verifyEvidence`. Pass: `mission_passed`, feedback, advance to next concept.
    Fail: `mission_failed`, feedback + retry. After the 3rd fail the reply also offers the
    skip path explicitly.
  - `whats_next` («נמשיך») → skip: `mission_skipped` + `debt_logged`, advance. Same
    philosophy as skipping a concept — debt, not a wall; the unit exam still gates the unit.
  - `question` → answered from teachingNotes (mission context included), stays in mission.
  - `confused` → re-render the mission task + evidence format, stays.
  - Short/unclear → remind the evidence format.
- Concepts without a mission: behavior unchanged, byte-for-byte.
- Warm-up/recap/exam: unchanged (missions never appear in warm-ups; skipped-mission debt
  resurfaces the concept's MCQ like any debt).

## Effects + DB

New effects `mission_passed` / `mission_failed` / `mission_skipped` → new `MissionProgress`
row (`@@unique([userId, courseSlug, conceptId])`, fields: status, attempts, lastAttemptAt).
**No evidence text is stored there** — data-minimal by product rule; the paste already lives in
ChatMessage like every message. Additive Prisma migration; `applyEffects` stays the only
learning-state writer.

## Session state

`sessionStateSchema`: phase enum gains `"mission"`; new `missionAttempts` int with
`.default(0)` so pre-existing persisted states parse cleanly (same trick as `reteachCount`).

## Pilot content (this merge)

Three bank missions on live courses — the simple single-tool tier:
1. `ai-basics` / `deterministic-vs-generated` — same prompt twice, paste both outputs.
2. `ai-basics` / `what-is-a-prompt` — vague vs specific rewrite, paste both prompts + outputs.
3. `build-ai-agents` / `retry-with-feedback` — feed the exact error back, paste error + retry
   prompt + outcome.

The fancier arcs (naive-then-verified) wait for the next content pass.

## Testing

All engine behavior tested with injected fakes (no DB/network): schema validation, state
back-compat, verifier prompt isolation + fail-closed parsing, the full mission FSM
(pass/fail/retry-cap/skip/question/format-reminder), applyEffects new kinds, content-real pins.
