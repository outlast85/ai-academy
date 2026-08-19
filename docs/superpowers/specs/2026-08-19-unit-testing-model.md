# Testing model v2 — unit tests only (owner decision, 2026-08-19)

Owner order + structured interview (8 answers), replacing the per-concept check
model that shipped with teacher v13. This spec is the single source of truth
for teacher v15 / engine work. Everything here is Gal's locked decision unless
marked (impl).

## The model

1. **No check after a lesson.** A lesson ends the interaction for that concept.
   If the concept has a mission, the mission fires **right after the lesson**
   (evidence-gated exactly as today; skip = debt). The student paces the course:
   a deterministic continue-hint follows each lesson/mission, and the next
   student message that isn't a question/confusion advances to the next lesson
   (impl: router `whats_next`/consent words; questions and confusion behave as
   today, then the continue-hint re-shows).
2. **Unit test at unit end** (offer stays consent-gated): **one question per
   concept** (6-8), fresh-context cold exam as today.
   - **Pass bar 60%** (was 80%).
   - **At/above the bar:** each missed question gets a **reteach — no retest**
     (bridged to the wrong pick, full disclosure; the test is over). The next
     unit then opens.
   - **Below the bar:** missed questions get the same reteach, and then the
     unit test must be **retaken** (impl: fresh draw from each concept's MCQ
     bank where bank size allows).
   - Missed questions log debt (feeds warm-ups); warm-up pass clears it.
3. **Course final after the last unit:** **one question per concept across the
   whole course** (~18-24), fresh-context cold exam. **Score + reteach of
   misses — NO gate**: the course completes regardless of score. No retake
   loop (a student may restart the course as today).
4. **Warm-ups stay** (>24h return: 1-2 questions on stalest-passed/debt
   material — unchanged).
5. **Same model for every course**, including cert-prep (NCP-AAI, Claude
   architect). Cert courses keep exam-style stems inside their tests.

## What dies

- The per-concept MCQ after every lesson (teach → check, v13's `teachAndCheck`).
- The 80% unit bar.
- Retest-until-correct on individual questions (the reteach ladder remains for
  questions/confusion during lessons, and for post-test reteaches).

## What this preserves deliberately

- One concept per message; student-paced progression; forward jumps banned.
- Missions as advancement substance (evidence over self-report).
- Warm-up spaced repetition + debt.
- Fresh-context examiner (model never grades with chat history).
- MCQ banks (3-5/concept) — now feeding unit tests, retakes, finals, warm-ups.

## Why (owner)

"After every lesson and concept there is a small test with one question — I
don't want it. We only test after each unit… a small test… and a reteach [for]
the failed ones without retest. We also have a test at the end of the course."
Per-concept checks made the tutor feel test-centered; testing moves to unit
boundaries, teaching stays the center.
