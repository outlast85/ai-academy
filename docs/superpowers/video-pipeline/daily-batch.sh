#!/bin/bash
# AI Academy daily video batch — deterministic, no AI, no deploy/wire actions.
# Consumes queue.tsv (slug<TAB>notebook<TAB>source_id<TAB>kind[lesson|intro]):
# fires generations, polls, downloads, gates voice pitch + duration, re-fires
# failed draws while daily budget remains. Passes land in the outbox for the
# in-session frame-check gate; failures stay queued for tomorrow.
set -u
NLM=${AIA_NLM:-$HOME/.local/bin/notebooklm}
PIPE=$HOME/Desktop/ai-academy/docs/superpowers/video-pipeline
QUEUE=${AIA_QUEUE:-$PIPE/queue.tsv}
OUTBOX=${AIA_OUTBOX:-$HOME/Desktop/ai-academy/.superpowers/sdd/video-outbox}
FF=${FFMPEG:-ffmpeg}
PITCH=$PIPE/voicepitch.py
LOG=${AIA_LOG:-$PIPE/daily-batch.log}
LOCK=${AIA_LOCK:-/tmp/aia-daily-batch.lock}
BUDGET=${AIA_BUDGET:-18}   # gens per run; leaves headroom on the 20/day Pro quota

log() { echo "$(date '+%F %T') $*" >> "$LOG"; }

[ -f "$QUEUE" ] || exit 0
exec 9>"$LOCK"; flock -n 9 || { log "SKIP: another run holds the lock"; exit 0; }
mkdir -p "$OUTBOX"
fired=0

gen_one() { # slug nb sid -> task id or empty
  $NLM generate video --prompt-file "$PIPE/steering-v4.txt" --format explainer \
    --style custom --style-prompt "$(cat "$PIPE/style-chalkboard.txt")" \
    --language he --retry 3 --no-wait --json -n "$2" -s "$3" 2>/dev/null |
    python3 -c "import json,sys
try: print(json.load(sys.stdin)['task_id'])
except Exception: pass"
}

while [ $fired -lt $BUDGET ] && [ -s "$QUEUE" ]; do
  declare -A TASK NB KIND
  TASK=(); NB=(); KIND=()
  while IFS=$'\t' read -r slug nb sid kind && [ $fired -lt $BUDGET ]; do
    tid=$(gen_one "$slug" "$nb" "$sid")
    if [ -z "$tid" ]; then log "QUOTA/ERR firing $slug — stopping fires"; break; fi
    TASK[$slug]=$tid; NB[$slug]=$nb; KIND[$slug]=${kind:-lesson}
    fired=$((fired+1)); log "FIRED $slug ($tid) [$fired/$BUDGET]"
  done < "$QUEUE"
  [ ${#TASK[@]} -eq 0 ] && break

  deadline=$(( $(date +%s) + ${AIA_DEADLINE:-3600} ))
  while [ ${#TASK[@]} -gt 0 ] && [ "$(date +%s)" -lt $deadline ]; do
    sleep "${AIA_POLL:-90}"
    for slug in "${!TASK[@]}"; do
      st=$($NLM artifact list -n "${NB[$slug]}" --json 2>/dev/null | python3 -c "
import json,sys
d=json.load(sys.stdin)
for a in d.get('artifacts',[]):
    if a['id']=='${TASK[$slug]}': print(a['status']); break" 2>/dev/null)
      if [ "$st" = "completed" ]; then
        tmp=/tmp/aia-$slug.mp4
        $NLM download video "$tmp" -n "${NB[$slug]}" -a "${TASK[$slug]}" --force >/dev/null 2>&1
        if [ ! -s "$tmp" ]; then log "DL-FAIL $slug (stays queued)"; unset "TASK[$slug]"; continue; fi
        hz=$(python3 "$PITCH" "$tmp" 2>/dev/null | grep -oP 'median F0 = \K[0-9]+')
        secs=$($FF -i "$tmp" 2>&1 | grep -oP 'Duration: \K[0-9:]+' | awk -F: '{printf "%d", $1*3600+$2*60+$3}')
        lo=90; hi=250; [ "${KIND[$slug]}" = "intro" ] && { lo=110; hi=250; }
        if [ "${hz:-0}" -ge 165 ] && [ "${secs:-0}" -ge $lo ] && [ "${secs:-0}" -le $hi ]; then
          mv "$tmp" "$OUTBOX/$slug.mp4"
          grep -vP "^$slug\t" "$QUEUE" > "$QUEUE.new"; mv "$QUEUE.new" "$QUEUE"
          log "PASS-A $slug (${hz}Hz ${secs}s) -> outbox"
        else
          rm -f "$tmp"; log "FAIL-A $slug (${hz:-?}Hz ${secs:-?}s) — requeue"
        fi
        unset "TASK[$slug]"
      elif [ "$st" = "failed" ]; then
        log "GEN-FAIL $slug — requeue"; unset "TASK[$slug]"
      fi
    done
  done
done
log "RUN DONE (fired=$fired, queue left=$(grep -c . "$QUEUE" 2>/dev/null || echo 0))"
