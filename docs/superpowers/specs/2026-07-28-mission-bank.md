# Mission bank — seeded from gold-standard mining (2026-07-28)

Concrete mission designs banked for the missions engine (approved: paste-back core, image-ready
seam). Sources: gap reports vs AI for Everyone / Elements of AI / HF Agents Course. All REMADE —
ideas only, our words. Design principles adopted from HF's certification mechanic:

- **Strict evidence format:** every mission defines a fixed evidence structure (named fields in a
  fenced block) — never free-text "it worked". The fresh-context verifier grades against
  `verificationNotes` with as little fuzzy judgment as possible.
- **Independently checkable artifacts:** evidence = real tool output (cell output, error text,
  API response), never the student's own account of what happened.
- **Tiered difficulty:** single-tool/<5-step missions before multi-tool/multi-step ones.
- **"Fail naive, then see why" arc** (best-proven HF move): where possible, the mission lets the
  student's unverified first attempt pass wrongly, then introduces the check that catches it.

## AI Basics (all: external tool = any real AI chat tool)

| Mission | Concept | Evidence |
|---|---|---|
| Run the SAME prompt twice; paste both outputs | `deterministic-vs-generated` | both outputs; verifier checks they are two plausible generations (differ, or student flags identical) |
| Vague prompt vs specific rewrite of the same request; paste both outputs | `what-is-a-prompt` | both prompts + both outputs; verifier checks the rewrite is materially more specific |
| Take one factual claim (number/date/quote) from an AI answer; verify against an independent source; paste both + match/mismatch | `guarding-against-hallucinations` | claim, source name, verdict; verifier checks the pair is coherent |
| Capstone: pitch an AI use for a task in the student's own life + one sentence on what would need verifying | course-level | written idea + verification note (self-checklist; no peer review) |

## Agents course

| Mission | Concept | Evidence |
|---|---|---|
| Naive-then-verified arc: submit a result with no verification → confidently-wrong pass → fresh-context check introduced that catches it | `generate-verify` / `fresh-context-verifier` | both rounds' outputs |
| Feed the EXACT error back (not "try again"); capped 2-3 attempts then escalate | `retry-with-feedback` | error text + retry prompt + outcome |
| Colab: run a provided snippet that calls a tool-style function; paste cell output | `tools-function-calling` | exact cell output |

## Python course

Colab paste-back exercises per spec §3 — author when missions engine lands (tracebacks, venv
output, API-call JSON are all natural strict artifacts).

## Explicitly rejected

Peer-review grading (Elements) — no such mechanic, by design. Public leaderboard (HF) — wrong
trust model for a no-data-collection product. GAIA benchmark itself — too heavyweight; only its
evidence-format principle is adopted.
