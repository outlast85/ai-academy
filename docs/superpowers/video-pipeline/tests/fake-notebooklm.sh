#!/bin/bash
# Offline stand-in for the notebooklm CLI. Behavior is keyed by SOURCE id:
#   src-pass    -> every draw downloads the FEMALE fixture (gate pass)
#   src-reroll  -> draw 1 downloads MALE (voice fail), draw 2+ FEMALE (pass)
#   src-toolong -> every draw downloads the over-length FEMALE fixture (fail)
# $AIA_STUB_STATE/quota_dead existing => every generate errors (quota case).
set -u
STATE=$AIA_STUB_STATE
case "$1 $2" in
  "generate video")
    [ -f "$STATE/quota_dead" ] && { echo "RATE_LIMITED" >&2; exit 1; }
    sid=""
    while [ $# -gt 0 ]; do [ "$1" = "-s" ] && sid=$2; shift; done
    n=$(cat "$STATE/count_$sid" 2>/dev/null || echo 0); n=$((n+1))
    echo "$n" > "$STATE/count_$sid"
    tid="task-$sid-$n"
    date +%s > "$STATE/born_$tid"
    printf '{"task_id": "%s"}\n' "$tid"
    ;;
  "artifact list")
    now=$(date +%s); first=1
    printf '{"artifacts":['
    for f in "$STATE"/born_*; do
      [ -e "$f" ] || continue
      tid=${f##*/born_}
      st=pending; [ $((now - $(cat "$f"))) -ge 2 ] && st=completed
      [ $first -eq 1 ] || printf ','
      first=0
      printf '{"id":"%s","status":"%s"}' "$tid" "$st"
    done
    printf ']}\n'
    ;;
  "download video")
    out=$3; tid=""
    while [ $# -gt 0 ]; do [ "$1" = "-a" ] && tid=$2; shift; done
    sid=${tid#task-}; n=${sid##*-}; sid=${sid%-*}
    case "$sid" in
      src-pass)    cp "$FIX_FEMALE" "$out" ;;
      src-reroll)  if [ "$n" = "1" ]; then cp "$FIX_MALE" "$out"; else cp "$FIX_FEMALE" "$out"; fi ;;
      src-toolong) cp "$FIX_LONG" "$out" ;;
    esac
    ;;
esac
