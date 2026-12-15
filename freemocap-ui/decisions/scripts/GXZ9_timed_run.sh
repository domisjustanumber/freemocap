#!/bin/bash
# script-purpose: local-study (the wall time of the freemocap UI test suites on the system of the author)
# ADR-GXZ9: run one test command in a folder of the repository and print one line: the mean CPU load of 5 one-second
# samples before the command (typeperf), the wall time, the exit code and the count lines of the test runner. The full
# output goes to <out>.txt. Keep <out> outside git.
#   bash freemocap-ui/decisions/scripts/GXZ9_timed_run.sh <out> freemocap-ui npm test
#   bash freemocap-ui/decisions/scripts/GXZ9_timed_run.sh <out> freemocap-ui npm run e2e -- --grep-invert "owned backend"
#   (the tree before ADR-GXZ9: npm run test:standard -- --grep-invert "owned backend")
#   bash freemocap-ui/decisions/scripts/GXZ9_timed_run.sh <out> freemocap-ui npx playwright test --reporter=list --workers=8
#   bash freemocap-ui/decisions/scripts/GXZ9_timed_run.sh <out> packages/freemocap-client npm test
# FREEMOCAP_TEST_PYTHON must name the Python of the environment of the repository.
out=$1; dir=$2; shift 2
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)/$dir" || exit 2
export PW_TEST_HTML_REPORT_OPEN=never
load=$(typeperf "\Processor(_Total)\% Processor Time" -si 1 -sc 5 2>/dev/null | tr -d '"\r' \
  | awk -F, 'NR>2 && $2+0==$2 {s+=$2;n++} END {if(n) printf "%.1f", s/n}')
t0=$(date +%s.%N)
"$@" > "$out.txt" 2>&1
rc=$?
t1=$(date +%s.%N)
# Playwright: "Running N tests using W workers" and "N passed (Xs)"; node --test: "tests N", "pass N", "fail N".
counts=$(grep -aE "Running [0-9]+ tests? using|^ +[0-9]+ (passed|failed|flaky|skipped|did not run|interrupted)|^[^ ]+ (tests|pass|fail|skipped) [0-9]+$" \
  "$out.txt" | tr -s ' ' | paste -sd ';' -)
echo "$(basename "$out") load=$load wall=$(awk "BEGIN{printf \"%.1f\", $t1 - $t0}") rc=$rc counts=$counts"
