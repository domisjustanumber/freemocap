#!/bin/bash
# script-purpose: local-study (the wall time of the freemocap test suites on the system of the author)
# ADR-7C82: run one test command in the repository root and print one line: the mean CPU load of 5 one-second
# samples before the command (typeperf), the wall time, the exit code and the last output line. The full output goes
# to <out>.txt. Keep <out> outside git.
#   bash decisions/scripts/7C82_timed_run.sh <out> <python> -m pytest freemocap/tests -m "not e2e and not slow" -q \
#     -p no:cacheprovider --durations=40 [-n 8]
#   bash decisions/scripts/7C82_timed_run.sh <out> <python> -m pytest tools/tests -q
# PYTHONPATH is the repository root, so that a spawn child or a fresh interpreter imports this checkout.
out=$1; shift
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)" || exit 2
export PYTHONPATH; PYTHONPATH=$(pwd -W 2>/dev/null || pwd)
load=$(typeperf "\Processor(_Total)\% Processor Time" -si 1 -sc 5 2>/dev/null | tr -d '"\r' \
  | awk -F, 'NR>2 && $2+0==$2 {s+=$2;n++} END {if(n) printf "%.1f", s/n}')
t0=$(date +%s.%N)
"$@" > "$out.txt" 2>&1
rc=$?
t1=$(date +%s.%N)
echo "$(basename "$out") load=$load wall=$(awk "BEGIN{printf \"%.1f\", $t1 - $t0}") rc=$rc tail=$(tail -1 "$out.txt")"
