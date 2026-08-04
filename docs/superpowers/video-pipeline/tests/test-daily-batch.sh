#!/bin/bash
# Offline test suite for daily-batch.sh — no network, no quota, fake CLI,
# real ffmpeg + real voicepitch on real fixture videos with known outcomes.
set -u
PIPE=$HOME/Desktop/ai-academy/docs/superpowers/video-pipeline
SCRIPT=$PIPE/daily-batch.sh
STUB=$PIPE/tests/fake-notebooklm.sh
FIXDIR=${FIXDIR:?set FIXDIR to dir holding fixture mp4s}
export FIX_FEMALE=$FIXDIR/agents--budgets-and-stop-r2.mp4     # 168Hz 176s -> pass
export FIX_MALE=$FIXDIR/agents--decompose-parallel-r4.mp4     # 129Hz      -> voice fail
export FIX_LONG=$FIXDIR/reliable-ai-intro-r7.mp4              # 180Hz 288s -> length fail

pass=0; fail=0
say() { echo "  $*"; }
verdict() { # name cond
  if eval "$2"; then pass=$((pass+1)); echo "PASS  $1"; else fail=$((fail+1)); echo "FAIL  $1"; fi
}

fresh() { # new isolated env in global $d (must NOT run in a subshell)
  d=$(mktemp -d /tmp/aia-test-XXXX)
  mkdir -p "$d/state" "$d/outbox"
  export AIA_STUB_STATE=$d/state AIA_NLM=$STUB AIA_QUEUE=$d/queue.tsv \
         AIA_OUTBOX=$d/outbox AIA_LOG=$d/log AIA_LOCK=$d/lock \
         AIA_POLL=2 AIA_DEADLINE=60
}

echo "T1: clean pass — fire, poll, download, gate, outbox, dequeue"
fresh
printf 'lesson-a\tnb1\tsrc-pass\tlesson\n' > "$AIA_QUEUE"
AIA_BUDGET=3 bash "$SCRIPT"
verdict "video in outbox"            '[ -s "$d/outbox/lesson-a.mp4" ]'
verdict "queue emptied"              '! grep -q lesson-a "$d/queue.tssv" 2>/dev/null && ! grep -q lesson-a "$AIA_QUEUE"'
verdict "log shows FIRED then PASS-A" 'grep -q "FIRED lesson-a" "$AIA_LOG" && grep -q "PASS-A lesson-a" "$AIA_LOG"'

echo "T2: male draw — auto re-roll same run, then pass"
fresh
printf 'lesson-b\tnb1\tsrc-reroll\tlesson\n' > "$AIA_QUEUE"
AIA_BUDGET=4 bash "$SCRIPT"
verdict "first draw failed the gate"  'grep -q "FAIL-A lesson-b" "$AIA_LOG"'
verdict "re-fired automatically"      '[ "$(grep -c "FIRED lesson-b" "$AIA_LOG")" -ge 2 ]'
verdict "second draw passed to outbox" '[ -s "$d/outbox/lesson-b.mp4" ] && ! grep -q lesson-b "$AIA_QUEUE"'

echo "T3: over-length draws — never pass, stay queued, stop at budget"
fresh
printf 'lesson-c\tnb1\tsrc-toolong\tlesson\n' > "$AIA_QUEUE"
AIA_BUDGET=2 bash "$SCRIPT"
verdict "nothing reached outbox"     '[ -z "$(ls -A "$d/outbox")" ]'
verdict "item still queued for tomorrow" 'grep -q lesson-c "$AIA_QUEUE"'
verdict "budget respected (2 fires)" '[ "$(grep -c "FIRED lesson-c" "$AIA_LOG")" -eq 2 ]'

echo "T4: quota exhausted — stop firing cleanly, queue intact"
fresh
printf 'lesson-d\tnb1\tsrc-pass\tlesson\n' > "$AIA_QUEUE"
touch "$AIA_STUB_STATE/quota_dead"
AIA_BUDGET=3 bash "$SCRIPT"
verdict "logged quota stop"          'grep -q "QUOTA/ERR" "$AIA_LOG"'
verdict "queue untouched"            'grep -q lesson-d "$AIA_QUEUE"'
verdict "clean exit, empty outbox"   '[ -z "$(ls -A "$d/outbox")" ]'

echo "T5: second run while one holds the lock — skips"
fresh
printf 'lesson-e\tnb1\tsrc-pass\tlesson\n' > "$AIA_QUEUE"
( exec 9>"$AIA_LOCK"; flock 9; sleep 6 ) &
holder=$!
sleep 1
AIA_BUDGET=3 bash "$SCRIPT"
verdict "run skipped under lock"     'grep -q "SKIP" "$AIA_LOG"'
wait $holder
echo
echo "RESULT: $pass passed, $fail failed"
[ $fail -eq 0 ]
