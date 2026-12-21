#!/bin/bash
# Temporary BOTP-37 diagnostics, dropped before the PR is ready.
# Runs the full coverage suite several times; if a run stalls, dumps what each node process is waiting on.
runs=${1:-5}
hangs=0
for i in $(seq 1 "$runs"); do
  rm -f /tmp/botp37.log
  npm run test:coverage > /tmp/full.log 2>&1 &
  pid=$!
  waited=0
  while kill -0 "$pid" 2>/dev/null && [ "$waited" -lt 420 ]; do sleep 5; waited=$((waited + 5)); done
  if kill -0 "$pid" 2>/dev/null; then
    hangs=$((hangs + 1))
    echo "== run $i stalled after ${waited}s"
    for p in $(pgrep -f "experimental-strip-types"); do
      echo "-- pid $p state=$(awk '{print $3}' /proc/$p/stat 2>/dev/null) wchan=$(cat /proc/$p/wchan 2>/dev/null)"
      tr '\0' ' ' < /proc/$p/cmdline | cut -c1-200; echo
      ls -l /proc/$p/fd/1 /proc/$p/fd/2 2>/dev/null | awk '{print $9, $10, $11}'
    done
    echo "-- markers"; tail -20 /tmp/botp37.log 2>/dev/null
    echo "-- last output"; tail -5 /tmp/full.log
    pkill -f "experimental-strip-types" || true
    wait "$pid" 2>/dev/null
  else
    wait "$pid"; rc=$?
    echo "== run $i finished rc=$rc in ${waited}s; $(grep -E '^ℹ (tests|fail) ' /tmp/full.log | tr '\n' ' ')"
    if [ "$rc" -ne 0 ]; then
      echo "-- markers"; grep -E "fifth|aborted|closed" /tmp/botp37.log 2>/dev/null
      echo "-- failing tests"; sed -n '/✖ failing tests:/,$p' /tmp/full.log | head -60
    fi
  fi
done
echo "BOTP37 RESULT stalls=$hangs of $runs"
