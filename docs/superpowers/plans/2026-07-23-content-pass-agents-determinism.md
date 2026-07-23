# Content Pass 1: Agents Course — Determinism Concept + MCQ Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the owner-approved "deterministic vs model-generated" named concept to the live agents course (with explicit emphasis + callback MCQs in later concepts), top up the two phase-1 concepts to full MCQ banks, and fix the known weak distractors — pure content, zero new code.

**Architecture:** All changes are to `content/courses/build-ai-agents.json` (zod-validated content-as-code), one deliberate test-pin update, and one spec decision record. The tutor engine is untouched; richer/corrected content flows through the existing hallucination fence (`teachingNotes`) and deterministic MCQ grading.

**Tech Stack:** JSON course content validated by `src/lib/content/schema.ts` (zod), Vitest (`tests/content-real.test.ts` pin), Next build as content gate.

## Global Constraints

- **Owner decision (2026-07-22, memory + this plan record it into the spec):** determinism is a **named concept in EVERY course**, taught with explicit emphasis (להדגיש) on why it matters in AI systems; callback MCQs appear in later units' banks; NOT repeated inside every lesson (would break one-concept-per-message + the «עד 120 מילים» cap).
- **Hallucination fence:** `teachingNotes` are the ONLY facts the tutor may teach. Notes = plain Hebrew, ~4–7 sentences, self-contained, English technical terms kept in English **every time** (never Hebrew-replaced).
- **No analogies/stories in new content** (teacher v11 owner rule). Domain-accurate self-references to how this app itself works (e.g. "בדיקת התשובות בקורס הזה היא קוד דטרמיניסטי") are facts, not analogies — allowed (precedent: `fresh-context-verifier`).
- **Never quiz an untaught term:** notes and MCQs for concept N may use only terms introduced in concepts ≤ N (unit order: unit 1 concepts 1→6, then unit 2 concepts 1→5).
- **MCQ rules (teacher-clean-questions):** clean cold stems (no answer or heavy hint baked in), plain-Hebrew phrasing, exactly 4 options, plausible distractors (wrong-but-tempting, never silly), `why` = one line explaining the right answer, no exam-style phrasing, options of comparable length, correct answers spread across indexes 0–3.
- **Remake-not-lift:** ideas may come from the loop-engineering KB; every sentence written fresh. No verbatim sentences.
- Bank size per concept: 3–5 MCQs (schema min 1, teacher rule 3–5).
- Gates for every task: `npm test` green + commit. `npm run build` at final review. No model calls needed anywhere in this plan.
- Branch: `feat/content-agents-determinism` off `master`. **Never push to master; merge happens only after Gal reads the new content (founder+Claude content review — spec §5).**

**Known accepted risk (documented):** inserting a concept at unit-1 position 3 shifts `conceptIndex` for any session currently mid-unit-1. Progress rows are keyed by `conceptId` (safe). The only known active user (QA user) is mid unit 2 — unaffected. Pre-launch, accepted.

---

### Task 1: Determinism concept in unit 1 + spec decision record + test pin

**Files:**
- Modify: `content/courses/build-ai-agents.json` (insert unit-1 concept at index 2)
- Modify: `tests/content-real.test.ts` (deliberate pin update `[5, 5]` → `[6, 5]`)
- Modify: `docs/superpowers/specs/2026-07-20-hebrew-ai-learning-app-design.md` (§5 — record the owner decision)

**Interfaces:**
- Consumes: `courseSchema` (`src/lib/content/schema.ts`): concept needs `id`, `title`, `teachingNotes`, `mcqs` (4 options, `correctIndex < options.length`, `why`).
- Produces: concept id `"deterministic-vs-generated"` at unit 1 index 2 (between `agent-loop-parts` and `tools-function-calling`). Tasks 2–4 rely on this id existing and on the term «דטרמיניסטי» being taught at unit-1 position 3.

**Placement rationale (do not move it):** position 3 uses only terms from concepts 1–2 (מודל, סוכן, לולאה, כלי — «כלי» is introduced in `agent-loop-parts` notes), and it must precede `guardrails-stop` and all of unit 2 so callback MCQs never quiz an untaught term.

- [ ] **Step 1: Update the test pin (fails first)**

In `tests/content-real.test.ts` change:

```ts
    expect(live[0].units.map((u) => u.concepts.length)).toEqual([5, 5]);
```

to:

```ts
    expect(live[0].units.map((u) => u.concepts.length)).toEqual([6, 5]);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- content-real`
Expected: FAIL — `[5, 5]` ≠ `[6, 5]` (content not yet added).

- [ ] **Step 3: Insert the concept**

In `content/courses/build-ai-agents.json`, unit `what-is-an-agent`, insert at concepts index 2 (after `agent-loop-parts`, before `tools-function-calling`). Draft below — polish the Hebrew for flow but keep every fact, the explicit emphasis sentence, and the app self-example:

```json
{
  "id": "deterministic-vs-generated",
  "title": "דטרמיניסטי או מיוצר: השאלה החשובה במערכות AI",
  "teachingNotes": "רכיב דטרמיניסטי (deterministic) מחזיר תמיד את אותה תוצאה עבור אותו קלט — קוד רגיל, חישוב, בדיקת תנאי. פלט מיוצר (generated) נוצר על ידי מודל מחדש בכל קריאה, ויכול להשתנות מהרצה להרצה גם כשהקלט זהה. כל מערכת AI אמיתית מורכבת משני הסוגים: הלולאה, תנאי העצירה והבדיקות הם קוד דטרמיניסטי; ההחלטות והטקסט מגיעים מהמודל. וזו הנקודה שחשוב להדגיש: זו שאלת התכנון החשובה ביותר במערכות AI — כל מה שחייב לעבוד אמין ובאותה צורה בכל פעם שמים בקוד דטרמיניסטי, ולמודל משאירים רק מה שדורש שיפוט או שפה. יתרון נוסף: מסלול דטרמיניסטי הוא מיידי וחינמי, בעוד שכל קריאה למודל עולה כסף וזמן. דוגמה מהקורס הזה עצמו: בדיקת התשובות שלכם בשאלות הבחירה היא קוד דטרמיניסטי — אף מודל לא מעורב בציון; ההסברים של המורה, לעומת זאת, מיוצרים על ידי מודל.",
  "mcqs": [
    {
      "stem": "מה מבדיל רכיב דטרמיניסטי מפלט של מודל?",
      "options": [
        "רכיב דטרמיניסטי דורש חומרה חזקה יותר מקריאה למודל",
        "רכיב דטרמיניסטי מחזיר תמיד אותה תוצאה לאותו קלט; פלט מודל יכול להשתנות בין קריאות",
        "רכיב דטרמיניסטי מטפל רק במספרים; מודל מטפל רק בטקסט",
        "אין הבדל מעשי — שניהם מחזירים תוצאות דומות"
      ],
      "correctIndex": 1,
      "why": "דטרמיניסטי = אותו קלט, אותה תוצאה, תמיד; פלט מודל נוצר מחדש בכל קריאה ולכן יכול להשתנות."
    },
    {
      "stem": "אתם מוסיפים למערכת תקרת הוצאה שחייבת לעבוד בכל ריצה, בלי יוצא מן הכלל. איפה נכון לממש אותה?",
      "options": [
        "בהוראות למודל, עם הדגשה שזה קריטי",
        "בקריאה נוספת למודל שתפקידה לוודא את התקרה",
        "בקוד דטרמיניסטי שעוטף את הלולאה",
        "בתיאור של אחד הכלים, כדי שהמודל יביא את זה בחשבון"
      ],
      "correctIndex": 2,
      "why": "מה שחייב לעבוד באותה צורה בכל פעם שייך לקוד דטרמיניסטי — פלט מודל משתנה ולכן אי אפשר לבנות עליו אכיפה."
    },
    {
      "stem": "חלק מהודעות המשתמשים במערכת אפשר לטפל בקוד פשוט במקום בקריאה למודל. מה מרוויחים מזה?",
      "options": [
        "תגובה מיידית, עלות אפס והתנהגות זהה בכל פעם",
        "המודל מתפנה ללמוד מהודעות מורכבות יותר",
        "רק חיסכון בכסף — המהירות והאמינות לא משתנות",
        "אפשרות להריץ את המערכת בלי מודל בכלל"
      ],
      "correctIndex": 0,
      "why": "מסלול דטרמיניסטי חוסך את שלושתם בבת אחת: זמן קריאה, עלות טוקנים, ושונות בין הרצות."
    }
  ]
}
```

- [ ] **Step 4: Record the owner decision in the spec**

In `docs/superpowers/specs/2026-07-20-hebrew-ai-learning-app-design.md` §5, append this bullet after the "Content pipeline" bullet:

```markdown
- **Determinism as a recurring theme (owner decision 2026-07-22):** every course carries
  a **named concept** on deterministic code vs model-generated output, taught with
  explicit emphasis (להדגיש) on why it matters in AI systems. Later units include
  callback MCQs ("איזה חלק כאן דטרמיניסטי?"). The warm-up system resurfaces it like any
  passed concept. NOT repeated inside every lesson — that would break the
  one-concept-per-message and «עד 120 מילים» rules. First implemented in the agents
  course (`deterministic-vs-generated`, unit 1).
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm test -- content-real` then `npm test`
Expected: PASS (schema validates the new concept; pin matches `[6, 5]`; full suite green).

- [ ] **Step 6: Commit**

```bash
git add content/courses/build-ai-agents.json tests/content-real.test.ts docs/superpowers/specs/2026-07-20-hebrew-ai-learning-app-design.md
git commit -m "content: determinism named concept in agents course (owner decision 2026-07-22)"
```

---

### Task 2: Determinism callback MCQs in later concepts

**Files:**
- Modify: `content/courses/build-ai-agents.json` (append 1 MCQ each to `guardrails-stop`, `fresh-context-verifier`, `budgets-and-stop`)

**Interfaces:**
- Consumes: concept id `deterministic-vs-generated` taught at unit-1 position 3 (Task 1) — the term «דטרמיניסטי» is now fair game for all three target concepts (they come after it).
- Produces: banks grow 3 → 4 MCQs (within the 3–5 rule) for the three concepts above. No id/order changes.

**Why these three:** they are the concepts where the deterministic/generated split is the actual point (guardrails enforced in code; deterministic exam grading vs model-written review; budget/stop enforcement) — matching the owner's "which part is deterministic?" callback style.

- [ ] **Step 1: Append the callback MCQs**

Append to `guardrails-stop.mcqs`:

```json
{
  "stem": "למה מעקה בטיחות נאכף בקוד ולא בבקשה בהוראות למודל?",
  "options": [
    "כי קוד רץ מהר יותר מקריאה למודל",
    "כי הוראות ארוכות מבלבלות את המודל",
    "כי כך אפשר לשנות את המעקה בלי לגעת בהוראות",
    "כי פלט מודל משתנה בין קריאות — אכיפה אמיתית חייבת להיות דטרמיניסטית"
  ],
  "correctIndex": 3,
  "why": "אכיפה שחייבת לעבוד בכל פעם שייכת לקוד דטרמיניסטי; בקשה למודל היא פלט מיוצר שיכול להשתנות."
}
```

Append to `fresh-context-verifier.mcqs`:

```json
{
  "stem": "במבחן יחידה בקורס הזה — איזה חלק דטרמיניסטי ואיזה מיוצר על ידי מודל?",
  "options": [
    "הציון דטרמיניסטי (השוואה למפתח תשובות); חוות הדעת הכתובה מיוצרת על ידי מודל",
    "שניהם דטרמיניסטיים — במבחנים אסור למודל להתערב",
    "שניהם מיוצרים על ידי מודל — רק מודל יכול להעריך תשובות",
    "הציון מיוצר על ידי מודל; חוות הדעת נבחרת מרשימה קבועה"
  ],
  "correctIndex": 0,
  "why": "התשובות נבדקות מול מפתח בקוד — אותו קלט, אותו ציון, תמיד; רק ניסוח חוות הדעת מגיע ממודל."
}
```

Append to `budgets-and-stop.mcqs`:

```json
{
  "stem": "בלולאת production — אילו מהחלקים הבאים חייבים להיות דטרמיניסטיים?",
  "options": [
    "ניסוח הדיווח על התקדמות הריצה",
    "תקרת התקציב ותנאי העצירה",
    "בחירת הכלי המתאים לכל צעד",
    "סיכום התוצרים בסוף הריצה"
  ],
  "correctIndex": 1,
  "why": "תקציב ועצירה הם גבולות שחייבים לעבוד בכל ריצה — לכן קוד דטרמיניסטי; ניסוח, בחירה וסיכום הם עבודת המודל."
}
```

Polish the Hebrew for flow if needed, but keep the "which part is deterministic" framing, 4 options, comparable option lengths.

- [ ] **Step 2: Run tests**

Run: `npm test`
Expected: PASS (schema allows 3–5 MCQs; no pins count MCQs).

- [ ] **Step 3: Commit**

```bash
git add content/courses/build-ai-agents.json
git commit -m "content: determinism callback MCQs in guardrails, verifier, budgets concepts"
```

---

### Task 3: MCQ bank top-up for phase-1 concepts

**Files:**
- Modify: `content/courses/build-ai-agents.json` (`llm-vs-agent` and `agent-loop-parts`: 1 → 3 MCQs each)

**Interfaces:**
- Consumes: existing single MCQs of both concepts (keep them EXACTLY as they are; append only).
- Produces: both banks at 3 MCQs, satisfying the teacher 3–5 bank rule. Note: the warm-up system always shows `mcqs[0]` of a queued concept — appending (not reordering) keeps warm-up behavior stable.

**Term constraint reminder:** `llm-vs-agent` is concept 1 — its MCQs may use only terms from its own notes (מודל שפה/LLM, סוכן/Agent, לולאה, כלים/tools — all present in its notes). `agent-loop-parts` may additionally use its four loop-stage terms (מטרה, החלטה, פעולה, תצפית). **Neither may use «דטרמיניסטי»** (taught later, at position 3).

- [ ] **Step 1: Append 2 MCQs to `llm-vs-agent`**

Fact-briefs to author from (write clean cold stems per Global Constraints; the existing MCQ has `correctIndex` 1 — spread the new correct answers to other indexes):

1. Recognition scenario: a system that only answers questions from its trained knowledge in one exchange — that is a plain language model, not an agent (no tools, no decision loop). Distractors: tempting "it's an agent because it answers smartly" framings.
2. What a pure LLM is missing for a multi-step real-world task: tools to act with + a decision loop that reacts to results (not: more parameters, longer answers, newer training data).

```json
{
  "stem": "מערכת מקבלת שאלה, עונה תשובה אחת מתוך הידע שלה, וזהו. מה זה?",
  "options": [
    "סוכן פשוט — כל תשובה חכמה היא פעולה של סוכן",
    "סוכן עם כלי אחד בלבד",
    "מודל שפה — אין כאן לולאת החלטות ואין כלים",
    "תלוי בגודל המודל שמאחורי המערכת"
  ],
  "correctIndex": 2,
  "why": "תשובה יחידה מתוך ידע פנימי היא מודל שפה; סוכן נדרש ללולאת החלטות ולכלים — לא לחוכמה."
},
{
  "stem": "מה חסר למודל שפה טהור כדי לבצע משימה רב-שלבית בעולם האמיתי?",
  "options": [
    "יותר פרמטרים ונתוני אימון עדכניים",
    "כלים לפעול איתם ולולאה שמגיבה לתוצאות",
    "יכולת לכתוב תשובות ארוכות ומפורטות יותר",
    "חיבור מהיר יותר לאינטרנט"
  ],
  "correctIndex": 1,
  "why": "משימה רב-שלבית דורשת לפעול, לראות תוצאה ולהחליט מה הלאה — בדיוק מה שכלים ולולאה מוסיפים למודל."
}
```

- [ ] **Step 2: Append 2 MCQs to `agent-loop-parts`**

Fact-briefs (existing MCQ's correct is index 3; spread new ones elsewhere):

1. Ordering: after the model receives an observation, the next stage is a decision (choose the next action) — the loop is decision → action → observation → decision...
2. Recognition: running a tool (search, file read, API call) is the "פעולה" stage.

```json
{
  "stem": "הסוכן קיבל זה עתה תצפית — תוצאת הכלי חזרה אליו. מה השלב הבא בלולאה?",
  "options": [
    "החלטה — לבחור את הפעולה הבאה לאור התוצאה",
    "מטרה — להגדיר מחדש את המשימה",
    "פעולה — להריץ שוב את אותו כלי",
    "תצפית נוספת — לחכות לעוד תוצאות"
  ],
  "correctIndex": 0,
  "why": "הלולאה מתקדמת תצפית → החלטה: התוצאה חוזרת למודל והוא בוחר לפיה את הצעד הבא."
},
{
  "stem": "הסוכן שולח בקשה ל-API של מזג האוויר. לאיזה שלב בלולאה זה שייך?",
  "options": [
    "מטרה",
    "החלטה",
    "פעולה",
    "תצפית"
  ],
  "correctIndex": 2,
  "why": "הרצת כלי — חיפוש, קריאת קובץ, קריאה ל-API — היא שלב הפעולה; התוצאה שתחזור תהיה התצפית."
}
```

- [ ] **Step 3: Run tests**

Run: `npm test`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add content/courses/build-ai-agents.json
git commit -m "content: full MCQ banks for phase-1 concepts (llm-vs-agent, agent-loop-parts)"
```

---

### Task 4: Distractor polish sweep

**Files:**
- Modify: `content/courses/build-ai-agents.json` (fix flagged MCQs; rebalance answer positions/lengths)

**Interfaces:**
- Consumes: full course content after Tasks 1–3.
- Produces: no structural changes — same ids, same concept order, same bank sizes; only option text, option order, and matching `correctIndex`/`why` edits.

**Flagged in the 2B final review (the deferred list this task closes):**
1. `decompose-parallel` MCQ 1 — correct answer is index 0 AND clearly the longest option (longest+first tell).
2. `generate-verify` MCQ 1 — two distractors are weak/silly («הבדיקה תיכשל רק אם הקוד ארוך מדי», «המודל יסרב לבדוק קוד שהוא עצמו כתב»).

- [ ] **Step 1: Fix `decompose-parallel` MCQ 1**

Move the correct option off index 0 and balance lengths. Replacement (correct now index 2, options comparable length):

```json
{
  "stem": "צריך לסכם 40 מסמכים לדוח אחד. איך עדיף לבנות את זה?",
  "options": [
    "לשלוח את כל 40 המסמכים בקריאה אחת עם הוראות מפורטות לדוח",
    "לסכם את המסמכים אחד-אחד באותה שיחה ארוכה, לפי הסדר",
    "לסכם כל מסמך בקריאה נפרדת בהקשר נקי, במקביל, ולמזג בסוף",
    "לתת למודל לבחור את המסמכים החשובים ולסכם רק אותם"
  ],
  "correctIndex": 2,
  "why": "פירוק לעבודות עצמאיות נותן לכל מסמך הקשר נקי וממוקד, ההרצה במקביל חוסכת זמן, והמיזוג מאחד בסוף."
}
```

- [ ] **Step 2: Fix `generate-verify` MCQ 1 distractors**

Keep the stem and the correct option (index 2) exactly; replace the two weak distractors with wrong-but-tempting ones:

```json
{
  "stem": "מודל כתב קוד עם באג שנובע מהנחה שגויה שהופיעה מוקדם בשיחה. מבקשים מאותה שיחה לבדוק את הקוד. מה סביר שיקרה?",
  "options": [
    "הבדיקה תמצא את הבאג — לבדוק תמיד קל יותר מלכתוב",
    "הבדיקה תמצא את הבאג, אבל רק אם מנסחים את בקשת הבדיקה בקפידה",
    "הבדיקה תאשר את הקוד — אותה הנחה שגויה יושבת גם בהקשר של הבדיקה",
    "הבדיקה תמצא באגים אחרים אך תפספס דווקא באגים לוגיים"
  ],
  "correctIndex": 2,
  "why": "ההקשר שיצר את הטעות נוטה לאשר אותה: ההנחה השגויה עדיין שם, ולכן הבדיקה חייבת לרוץ בנפרד."
}
```

- [ ] **Step 3: Course-wide balance check**

Run this from the repo root and inspect the output:

```bash
python3 - <<'EOF'
import json
c = json.load(open('content/courses/build-ai-agents.json'))
dist = {0:0, 1:0, 2:0, 3:0}
tells = []
for u in c['units']:
    for con in u['concepts']:
        for i, m in enumerate(con['mcqs']):
            dist[m['correctIndex']] += 1
            longest = max(range(len(m['options'])), key=lambda j: len(m['options'][j]))
            if longest == m['correctIndex']:
                tells.append(f"{con['id']} q{i+1} (correct is longest)")
print('correctIndex distribution:', dist)
print('longest-option-is-correct:', len(tells))
for t in tells: print(' -', t)
EOF
```

Expected: distribution roughly even (no index with more than ~40% of the total); longest-option-is-correct in a minority of questions (some are unavoidable — e.g. the 4-word stage-name banks). Where a "correct is longest" case is easily fixable by trimming the correct option or lengthening one distractor **without weakening it**, fix it; do not force it to zero at the cost of clarity.

- [ ] **Step 4: Run tests**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add content/courses/build-ai-agents.json
git commit -m "content: distractor polish — decompose-parallel & generate-verify fixes, balance sweep"
```

---

## Final Review Gate

- `npm test` (full suite) + `npm run build` (content-validation gate) green.
- Final whole-branch review per repo process (fresh reviewer over the full diff; gates on the Global Constraints content rules).
- Update `.superpowers/sdd/progress.md` with the phase ledger.
- **Merge is blocked on Gal:** present the new/changed Hebrew content (the determinism concept + all new MCQs) for founder content review — content is product.

## Self-Review (done at planning time)

- **Spec coverage:** owner determinism decision → Task 1 (concept + emphasis + spec record) + Task 2 (callback MCQs); teacher 3–5 bank rule → Task 3; 2B deferred distractor list → Task 4. Remaining content-pass items (other 3 courses, screenshot library, missions engine) are separate plans by design.
- **Type consistency:** concept id `deterministic-vs-generated` identical in Tasks 1–2; no code symbols involved.
- **Placeholder scan:** content tasks carry full draft JSON or fact-briefs with explicit facts (repo precedent from the 2B plan, Task 7); no TBDs.
