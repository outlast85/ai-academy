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
  template). Tone line updated 2026-07-29 (calm/SLOW pace + pauses — owner: v5 narration too
  fast). Title is NOT steered — it comes from the source's H1 + `--title` (verify on
  early videos; add an explicit title line only if v4 testing shows it's needed).
- Working name ban: no "AI Academy" (or future undecided branding) inside sources — videos
  outlive naming decisions.

## Source docs (the video IS the source)

The generator is a text-to-script paraphraser: it narrates the source's own narrative shape
and skips meta-instructions. Therefore:
00. **OWNER RULE (Gal, 2026-07-29): course-intro videos only for END-TO-END-COMPLETE
   courses.** A course intro summarizes the whole curriculum — if lessons get added later,
   the intro is wrong and must be redone (happened to agents: intro shipped at 2 units,
   course grew to 4). Order of work: finish the course, then its intro. Lesson videos are
   always safe to make (lessons are append-only once shipped). Intros generated for
   not-yet-complete courses are DRAFTS — gate them, keep them, don't wire them into the app.
0. **OWNER RULE (Gal, 2026-07-29): videos never sell the course.** The viewer is already
   enrolled — no course advantages, no learning-method explanation (chat teacher, MCQs,
   exams), no logistics (free/own-pace/anywhere), no "most people use AI…" framing. An intro
   video previews WHAT THE STUDENT WILL LEARN — the material itself, unit by unit — and ends
   by pointing into the first lesson. (v4 broke this: it was generated from the old pitch doc
   `notebooklm-intro-source.md` — that file is marketing-only now, NEVER a video source.
   Correct template: `.superpowers/sdd/notebooklm-agents-intro-preview.md`.)
1. One purpose-built doc per video. **Course-intro = GENERAL (owner, 2026-07-29): ≤200 words,
   ~4 short paragraphs, NO concept-by-concept enumeration** — big-picture what-the-course-is +
   what-you'll-learn in broad strokes + outcomes + "מתחילים ביחידה 1". Detail belongs to
   lesson videos. (v5 broke this: a dense 8-paragraph source → 6-min fast-talking detail dump.
   Density drives BOTH length and narration pace.) Correct template:
   `.superpowers/sdd/notebooklm-agents-intro-general.md`. Lesson-aid ≈ 2-3 short sections from
   that concept's teachingNotes, rewritten as spoken prose.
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

Principle (learned the hard way on v4): check fitness-for-purpose, not just
faithfulness-to-source — a video can match its source perfectly and still be the wrong video.

**A. Deterministic checks (script/ffprobe — run first, zero judgment):**
   - Duration in range: intro 2–4 min, lesson-aid 1.5–4 min (documented 2.6x variance —
     a 45s stub or a 12-min ramble both fail)
   - **Voice pitch (owner preference: the female narrator):** `python3 voicepitch.py <mp4>` —
     median F0 must be FEMALE-range (≥165 Hz; calibrated v4=178Hz=liked, v5=140Hz=rejected).
     The CLI has NO voice option — voice is a per-generation lottery, so a male-range draw
     means regenerate immediately (cheap on Pro quota; screen BEFORE any frame work).
   - Audio stream exists; no silent stretch >15s (`ffmpeg silencedetect`)
   - Transcript scan (see Whisper note below) for banned strings: «מסמך», «מקור», «סקירה»,
     working names («AI Academy» or any future branding), «הרשמו», «כמו ש-» analogy openers

**B. Frame read (`ffmpeg-static` fps=1/5 → contact sheets → READ every sheet):**
   - Language actually Hebrew (silent English fallback is a real reported failure)
   - No reviewer persona (no «מסמך/מקור/סקירה» on slides; teacher voice)
   - No course-selling (owner rule): zero method/logistics/advantages slides — only material;
     ending points into the material (no external CTA, no "subscribe/learn more")
   - Title correct; section order matches source; style consistent with previous videos
   - RTL slide text unscrambled (mixed Hebrew/English lines especially); no tofu/garbled glyphs

**C. Content read (frames + transcript vs the source doc):**
   - NO analogies or metaphors — the teacher's owner rule applies to videos too (narrators
     love "תחשבו על זה כמו…"; slides can carry them as drawings). Hard fail.
   - No facts beyond the source: no invented numbers, no invented examples, and especially no
     claims about real companies/products that the source doesn't make
   - Professional terms stay in ENGLISH (tools, context, agent…) exactly like the course —
     a video that Hebrew-izes a term teaches vocabulary the tutor will contradict
   - Terminology matches the course's concepts (same words for the same ideas — the video and
     the tutor must never define a term differently)

**D. Per-wave (not per-video):**
   - Full listen to 1 video per wave of 5 (narration tone, English-term pronunciation,
     narration actually matches slides); full listen on ANY template/steering change
   - Style drift check: first-frames of the wave side-by-side vs earlier waves

**Whisper note:** narration checks need text. Plan for the batch: extract audio → OpenAI
`whisper-1` transcription (~$0.006/min ⇒ ~$2–3 for the whole ~90-video batch, key = the
existing OpenAI key) → run gate A/C on the transcript, not just slides. Until wired, A's
transcript scan and C's narration checks run as spot-listens per wave.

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
