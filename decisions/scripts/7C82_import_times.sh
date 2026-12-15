#!/bin/bash
# script-purpose: local-study (the import time of freemocap modules in a fresh interpreter on the system of the author)
# ADR-7C82: print the import time in seconds of each module in 3 fresh interpreters (`python -B`), with PYTHONPATH set
# to <checkout>. Run it once for the old checkout and once for the new one.
#   bash decisions/scripts/7C82_import_times.sh <python> <checkout> <module>...
py=$1; root=$2; shift 2
cd "$root" || exit 2
export PYTHONPATH; PYTHONPATH=$(pwd -W 2>/dev/null || pwd)
for m in "$@"; do
  ts=""
  for i in 1 2 3; do
    ts="$ts $("$py" -B -c "import time,importlib; t=time.perf_counter(); importlib.import_module('$m'); print(round(time.perf_counter()-t,2))" 2>/dev/null | tail -1)"
  done
  echo "$m:$ts"
done
