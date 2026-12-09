# NAN5 — Facts through skellytracker; the version; the build identity by the shared tree rule

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#build-identity-facts-and-the-tree-rule](../../current-work-plans/02-pipeline/certification.md#build-identity-facts-and-the-tree-rule),
2026-12-09 (owner approved the absorb; PR: pending). It was accepted on 2026-12-04 (owner: "one modified-tree rule for
all repositories; an unknown untracked file makes the tree `modified-tree`"; built on 2026-12-07). It supersedes
[FJ53](FJ53-build-identity-from-git-in-a-source-checkout.md) in full.

## Decision

Items 1 to 3 and 5 to 7 keep the rules of FJ53. Item 4 changes.

1. **ONNX Runtime through skellytracker.** freemocap must not declare `onnx` or `onnxruntime` as a dependency.
   The dev pin `onnx==1.22.0` stays only for the legacy tracker benchmark. `freemocap.spec` collects no ONNX
   Runtime file. PyInstaller loads the `hook-onnxruntime.py` of skellytracker through `pyinstaller40`.
2. **Import order.** No freemocap module imports `onnxruntime` before skellytracker. `import skellytracker` sets
   `ORT_DISABLE_TELEMETRY=1`.
3. **Version.** `freemocap.__version__` is SemVer with no leading `v`. A change of its form changes each reader
   in the same commit.
4. **Build identity.** `source_read()` in `freemocap/system/certify/report_file.py` gives `package.commit`,
   `package.tree_modified`, `details.tree_rule` and `details.tree_read`, one time for each process.
   `source_identity()` gives the first two and the `commit` of the `app` block.
   - A CI build (`BUILD_GIT_SHA` is 40 hex digits): `BUILD_GIT_SHA`, `BUILD_TREE_MODIFIED`, `null`, `build-file`.
     The workflow computes `BUILD_TREE_MODIFIED` before it writes `build_info.py`. The value in the repository
     stays `None`.
   - A frozen app, or no `.git` beside the package folder: `null`, `null`, `null`, `build-file`.
   - Else `freemocap/system/certify/source_tree.py` reads the checkout: four read-only git calls with one
     deadline of 10 s, a kill of the process tree at the deadline, no `GIT_` variable of the caller and no console
     window on Windows. Call 1 must give an empty prefix, else `not-top`: a root inside another repository never
     gives the commit of that repository. No answer gives `null` values and `no-git`, `git-failed`,
     `git-timed-out` or `not-top`.
   - `judge` applies the shared tree rule of the kit (`certify-tree-rule.toml`, block `certify-tree-rule`).
     A path of class A makes `tree_modified` true: code, tests, tools, lock files, `.gitignore`, the rule file,
     each unknown untracked file and each ignored file in a code root. Class B does not count: the `allowed`
     patterns. Mode bits never count. No rule file gives `true` and a `null` rule.
   - The `[repo]` table of this repository: `code_roots` `freemocap/`, `freemocap-ui/`, `packages/`, `shared/`
     and `tools/`; `allowed` the two module logs; `ignored_in_code` the `node_modules` folders, `.test-artifacts`
     and the UI build output. Its `version` is the second number of `tree_rule`.
   - A test runs each case of `certify-tree-rule-cases.toml` through `judge`. No path, file name, count or git
     text goes into the report or the log.
5. **Hardware facts.** skellytracker is the only home of the hardware facts and the live metrics. The
   `app_opened` ping stays in freemocap and takes `probe_host()` and `probe_environment().python.version`.
   `load_snapshot()` uses `LiveSampler`, and its load average is `load_average_1m`.
6. **psutil.** freemocap imports `psutil` directly, so `pyproject.toml` declares it.
7. **UTF-8 output.** `freemocap/__main__.py` sets stdout and stderr to UTF-8 before each other import. A frozen
   app ignores `PYTHONUTF8`. skellylogs does not change for this.

## Reason

- The owner wants one meaning of `tree_modified: false` in each repository. An own file in a code folder can
  change what runs, so it must make the evidence not valid.
- `details.tree_rule` and `details.tree_read` follow skellycam (its spec 3.5.16). Format 1.10.0 has no
  `package.tree_rule`, and `details` takes the facts of a package.
- The reasons of FJ53 for items 1 to 3 and 5 to 7 stay.

## Consequences

- A developer must add, delete or move an own file to an allowed folder (`plans/`, `research/`) before a run
  that must count. The tester steps of `README.md` say so.
- The kit units are a byte copy of kit commit 5d041d8: freemocap has no `tools/kit_sync.py` and no `kit.toml`.
- The CI build keeps `git status --porcelain --untracked-files=no` for `BUILD_TREE_MODIFIED` until a CI change
  uses the rule ([open-work.md](../open-work.md)).

## Evidence

- On 2026-12-07, a local clone of 768fa2fc judged by the rule gave `false`. In this work tree the four calls took
  about 3 s, most of it the ignored files of `node_modules`.
- Tests: `freemocap/tests/test_certify_source_tree.py` and `freemocap/tests/test_certify_report_file.py`.

## Alternatives rejected

- **Untracked files do not count** (FJ53). An own module in a code folder then keeps the evidence valid.

## Not repeated

- Do not add `onnxruntime` hidden imports or excludes to `freemocap.spec`. The hook of skellytracker owns them.
- Look for `.git` beside the package folder, not above it: in a `.venv` inside a checkout, git finds the outer
  checkout.
- Do not use `subprocess.run(timeout=...)` for git: a child of git keeps the pipes open after the kill.

## Open work

[open-work.md](../open-work.md)
