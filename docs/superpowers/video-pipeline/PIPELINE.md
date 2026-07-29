# AI Academy video pipeline — NotebookLM CLI (canonical recipe)

Distilled 2026-07-29 from 4 research passes (~100 sources incl. an empirical 16-test steering
study) + our own generations. The `/nblm-video` skill wraps this; this file is the truth.

## Fixed decisions

- Format: **explainer** only (the ONLY Hebrew-capable video format — cinematic/short are
  English-only by design). Language: `--language he`; also set the notebook's output language
  to Hebrew once (per-notebook setting, needs Save).
- Style: `--style custom --style-prompt "$(cat style-chalkboard.txt)"` — versioned constant,
  NEVER retyped or paraphrased (series consistency depends on the exact string). Fallback if
  custom underperforms: `--style whiteboard`.
  Tested 2026-07-29 («chalkboard-style-test.mp4» on Gal's Desktop): custom chalkboard DOES
  render (~2/3 of the video, true dark-board/white-chalk/yellow) but drifted to light slides
  in the last minute AND several slide labels came out English ("Input Prompt", "Confidently
  Wrong Output") while the doodle/auto template stayed all-Hebrew. Style pick = Gal's call;
  doodle = the reliable default for the batch until chalkboard is re-tested.
- Steering: `steering-v4.txt` — persona line FIRST and dominant (Mono-Lever Rule: stacked
  instructions degrade each other; the 4-field block below it is the community's most-reused
  template). Title is NOT steered — it comes from the source's H1 + `--title` (verify on
  early videos; add an explicit title line only if v4 testing shows it's needed).
- Working name ban: no "AI Academy" (or future undecided branding) inside sources — videos
  outlive naming decisions.

## Source docs (the video IS the source)

The generator is a text-to-script paraphraser: it narrates the source's own narrative shape
and skips meta-instructions. Therefore:
0. **OWNER RULE (Gal, 2026-07-29): videos never sell the course.** The viewer is already
   enrolled — no course advantages, no learning-method explanation (chat teacher, MCQs,
   exams), no logistics (free/own-pace/anywhere), no "most people use AI…" framing. An intro
   video previews WHAT THE STUDENT WILL LEARN — the material itself, unit by unit — and ends
   by pointing into the first lesson. (v4 broke this: it was generated from the old pitch doc
   `notebooklm-intro-source.md` — that file is marketing-only now, NEVER a video source.
   Correct template: `.superpowers/sdd/notebooklm-agents-intro-preview.md`.)
1. One purpose-built doc per video. Course-intro ≈ 4 paragraphs; lesson-aid ≈ 2-3 short
   sections from that concept's teachingNotes, rewritten as spoken prose.
2. Written as the narration itself — full sentences, one idea per paragraph, H1 title +
   H2 section headings (headings map to scene boundaries).
3. Every must-keep fact/number as a standalone POSITIVE sentence (negations get fabricated
   into opposites). No tables/footnotes for load-bearing facts.
4. Substantive but not dense; if it needs more depth, make two videos.
5. **Upload MARKDOWN via CLI** (better structural fidelity than PDF). PDFs exist only for
   Gal's human review (his viewers scramble bidi text files — see memory).

## Batch architecture

- ONE notebook per course, all lesson sources inside, `-s <source_id>` selects per
  generation (quota is per-user/day, not per-notebook). Course notebooks: agents =
  «בניית סוכני AI» (eef08d34).
- ⚠ `notebooklm create` does NOT switch context — `source add` right after create lands in
  the PREVIOUS notebook. Always `use <id>` (or `create --use`) first, then verify with
  `source list` before generating.
- Quota: free 3/day · Plus 6 · Pro 20 · Ultra 100+. Batch of ~90 = Pro-month (~$20, Gal's
  call) or ~4 weeks free.
- Validation waves: generate ~5 → frame-check ALL → adjust template → scale. Never all-at-once
  (documented non-determinism: up to 2.6x duration variance on identical inputs).
- Always `--retry 3` on generate; poll with `artifact wait <id> --timeout 2400` (default 300s
  is too short for video); prefer `--no-wait --json` + background pollers.
- Multi-day unattended runs: `notebooklm login --master-token` (self-healing auth).
- Cleanup: old artifacts never expire — periodic `artifact list --json` sweep + `artifact
  delete -y` after archiving.

## Mandatory verification gate (before Gal ever sees a video)

1. Download → extract frames (`ffmpeg-static`, fps=1/5) → contact sheet → READ it:
   - Language actually Hebrew (silent English fallback is a real reported failure)
   - No reviewer persona (no «מסמך/מקור/סקירה» on slides; teacher voice)
   - No course-selling (owner rule): zero method/logistics/advantages slides — only material
   - Title correct; section order matches source; style consistent with previous videos
   - RTL slide text unscrambled (mixed Hebrew/English lines especially)
2. Fact-check load-bearing claims against the source (the pipeline is documented to invent
   numbers and amplify stakes even with good steering).
3. First batch only: listening test for English-term pronunciation inside Hebrew narration
   ("agent", "tools" — reported to sound artificial sometimes; no known niqqud trick, worth
   one internal experiment).

## CLI quick reference (v0.7.3 — PINNED; 0.8.0 is pre-release, syntax differs)

    notebooklm use <notebook-partial-id>
    notebooklm source add lesson.md --title "<h1 title>"
    notebooklm generate video --prompt-file steering-v4.txt --format explainer \
      --style custom --style-prompt "$(cat style-chalkboard.txt)" \
      --language he --retry 3 --no-wait --json     # returns task_id
    notebooklm artifact wait <task-id> --timeout 2400
    notebooklm download video out.mp4

Google-side breakage playbook: writes fail while reads work → payload drift; use
`NOTEBOOKLM_DEBUG_RPC=1`, `NOTEBOOKLM_RPC_OVERRIDES` (same-day patch), check the
notebooklm-py issues. Login "frame was detached" → just rerun login.

Bonus channels from the same sources (free cross-checks): `generate quiz` = independent
second opinion vs our MCQ bank; `generate slide-deck` exports .pptx = editable static
lesson media; audio overviews need persona adaptation (two-host banter ≠ teacher rules).

Quiz cross-check recipe (proven 2026-07-29, Pro quota = 100/day):
- Language: `notebooklm language set he` ONCE (global, server-synced) — the description
  arg does NOT control quiz language (a Hebrew-steered run still came out English).
- `generate quiz --quantity more --difficulty medium -s <src> --wait --timeout 240 --json`
  (completes in seconds-minutes), then `download quiz out.json --latest`.
- Output schema: `{title, questions:[{question, answerOptions:[{text,isCorrect,rationale}],
  hint}]}` — directly diffable against our MCQ banks by a model judge.
- Caveats: stems say «לפי המקור» (reviewer phrasing — fine for cross-check, NEVER
  student-facing) and math-ish terms can render as `$AI$`; judge accordingly.

Research files (session scratchpad, re-mine if lost): research-nblm-{steering,sources,hebrew,automation}.md
