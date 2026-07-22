# Answer Shelf — parked post-launch idea (2026-07-22)

**Status: PARKED. Not scheduled. Prerequisites below must pass first.**

Owner idea (2026-07-22): cut per-turn cost so the app can stay genuinely free —
the mission is making Israelis stronger with AI at zero price.

## The idea

Two-tier serving for tutor replies:

1. **Shelf:** a pool of pre-generated, pre-reviewed replies per teaching
   situation — keyed by (concept, turn kind, reteach step). E.g., ~10 vetted
   teaching openers for "first lesson on LangSmith".
2. **Picker:** a small cheap model that only *selects* the best-fitting shelf
   reply for the student's message — never writes text. Same operation as the
   existing `Classify` seam ("choose 1 of N").
3. **Fallback:** when nothing fits (new question, new phrasing), the strong
   model generates a fresh reply live; the reply is *proposed* for the shelf.

## Why it fits this codebase

- The engine already knows the student's exact position (concept, reteach
  count), so each shelf is small and specific — selection among ~10, not 10k.
- The picker is a `Classify` call — the seam already exists.
- Shelf entries can be judged/reviewed offline *before* any student sees them —
  higher consistency than live generation.
- The first teach of a concept is identical for every student (no
  personalization — owner rule), so it is the ideal first shelf.

## Known risks (owner named the first one)

- **Picker false-positives:** choosing an almost-right answer instead of
  declaring "no fit → fallback". This is the hard tuning problem; the picker
  must be biased toward fallback.
- **Unvetted store-back:** auto-adding fallback replies to the shelf slowly
  refills it with unreviewed answers. Store-back must pass a review step
  (judge-scored or founder-approved) before admission.
- Reteach ladder multiplies shelf keys (concept × step × method) — bounded but
  real authoring/review surface.

## Prerequisites (in order)

1. **Model bake-off** (spec §7) — decides which model writes shelf content and
   which small model is a good-enough picker.
2. **Launch + real traffic** — LangSmith traces show which student questions
   repeat; that measures the shelf hit rate and the actual saving before any
   build.
3. **Cost data says it matters** — today a turn costs ~$0.006 with prompt
   caching; the shelf pays off only at scale.

## Decision gate

Build only when: bake-off done, app launched, and LangSmith shows repeated
question clusters where a shelf would absorb a meaningful share of turns.
