#!/usr/bin/env bash
# Runs every suite. Usage: bash test/run-all.sh   (needs xvfb on Linux; on Windows/macOS run the suites directly)
cd "$(dirname "$0")/.."
ELEC="npx electron"; FLAGS="--no-sandbox --disable-gpu"
RUN="xvfb-run -a"; command -v xvfb-run >/dev/null || RUN=""
fail=0; total=0
run() { name="$1"; shift; total=$((total+1)); out=$(timeout 180 $RUN "$@" 2>&1); code=$?
  p=$(echo "$out" | grep -c '^PASS'); f=$(echo "$out" | grep -c '^FAIL')
  if [ $code -ne 0 ] || [ $f -gt 0 ]; then echo "FAIL  $name  (pass=$p fail=$f exit=$code)"; echo "$out" | grep '^FAIL' | head -5; fail=$((fail+1)); else echo "ok    $name  ($p checks)"; fi; }
run suggest   node test/suggest.js
run gaming    node test/gaming.js
run store     $ELEC test/store.js $FLAGS
run smoke     $ELEC test/smoke.js $FLAGS
run features  $ELEC test/features.js $FLAGS
run reader    $ELEC test/reader.js $FLAGS
run downloads $ELEC test/downloads.js $FLAGS
run pins      $ELEC test/pins.js $FLAGS
run actions   $ELEC test/actions.js $FLAGS
run e2e       node test/e2e.js
run security  node test/security.js
run session   node test/session.js
run groups    node test/groups.js
run taborder  node test/taborder.js
run reorder   node test/reorder.js
run gamemode  node test/gamemode.js
run split     node test/split.js
run splitlive node test/splitlive.js
run readersafe node test/readersafe.js
run readerlive node test/readerlive.js
run plan      node test/plan.js
run extensions node test/extensions.js
run extlive   $ELEC test/extlive.js $FLAGS
run planlive  node test/planlive.js
run urlinput  node test/urlinput.js
run pdfexport node test/pdfexport.js
run pdflive   node test/pdflive.js
run cleardata node test/cleardata.js
run cleardatalive node test/cleardatalive.js
run localai   node test/localai.js
run claudeapi node test/claudeapi.js
run bookmarks node test/bookmarks.js
run bookmarkslive node test/bookmarkslive.js
run sitepermissions node test/sitepermissions.js
run sitepermissionslive node test/sitepermissionslive.js
run redirectlive node test/redirectlive.js
run zoom node test/zoom.js
run zoomlive node test/zoomlive.js
run tabmute node test/tabmute.js

run contrast        node test/contrast.js
run contrast-chrome node test/contrast-chrome.js
run lite        node test/lite.js

run modelhub    node test/modelhub.js

run ollama      node test/ollama.js

run gamelib     node test/gamelib.js

run hublive     node test/hublive.js

run gamelive    node test/gamelive.js

run gamepad      node test/gamepad.js

run gamepadlive  node test/gamepadlive.js

echo; [ $fail -eq 0 ] && echo "ALL $total SUITES PASSED" || echo "$fail of $total SUITES FAILED"
exit $fail
