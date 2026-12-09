# script-purpose: local-study (the total time of the quick certify module of freemocap on the system of the author)
"""ADR-RCP7: time `freemocap.certify("quick")` in 5 new processes. Print the result of each check, the evidence reasons
and the min, median and max of the time of the `certify` call.

    uv run python decisions/scripts/RCP7_time_quick_module.py <data folder>

Each process gets `FREEMOCAP_BASE_FOLDER=<data folder>`, so the runs do not write to the real data folder of the user."""
import json
import os
import statistics
import subprocess
import sys

RUNS = 5
MARK = "RCP7-RESULT "
CHILD = f"""
import json, time, freemocap
started = time.perf_counter()
report = freemocap.certify("quick")
print({MARK!r} + json.dumps({{"seconds": time.perf_counter() - started, "reasons": report["evidence"]["reasons"],
                              "checks": [[row["name"], row["result"], row["reason"]] for row in report["checks"]]}}))
"""


def main(folder: str) -> None:
    os.makedirs(folder, exist_ok=True)
    totals = []
    for run in range(1, RUNS + 1):
        out = subprocess.run([sys.executable, "-c", CHILD], env={**os.environ, "FREEMOCAP_BASE_FOLDER": folder},
                             capture_output=True, text=True, check=True).stdout
        result = json.loads(next(line for line in out.splitlines() if line.startswith(MARK))[len(MARK):])
        totals.append(result["seconds"])
        print(f"run {run}: {result['seconds']:.2f} s, evidence reasons {result['reasons']}")
        for name, check, reason in result["checks"]:
            print(f"  {name}: {check}" + (f" ({reason})" if reason else ""))
    print(f"{RUNS} runs: min {min(totals):.2f} s, median {statistics.median(totals):.2f} s, max {max(totals):.2f} s")


if __name__ == "__main__":
    main(sys.argv[1])
