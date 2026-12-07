# FJ53 — ONNX Runtime and hardware facts come from skellytracker; the version; the build identity from git in a checkout

**Status:** superseded by [NAN5](NAN5-build-identity-by-the-shared-tree-rule.md), 2026-12-07 (owner; PR: pending).
It was accepted on 2026-12-04 (owner: yes to "a dev run from a clean git checkout writes its real commit into the
report, so that its reports count; a changed tree is still marked `modified-tree`"). It supersedes
[H3ZJ](H3ZJ-onnx-runtime-hardware-facts-and-build-identity.md) in full.

## Decision

Items 1 to 3 and 5 to 7 keep the rules of H3ZJ. Item 4 changes.

1. **ONNX Runtime through skellytracker.** freemocap must not declare `onnx` or `onnxruntime` as a dependency.
   Both come through skellytracker. The dev pin `onnx==1.22.0` of `pyproject.toml` stays only for the legacy
   tracker benchmark, and it goes with that benchmark. `freemocap.spec` collects no ONNX Runtime file. PyInstaller
   loads the `hook-onnxruntime.py` of skellytracker through the `pyinstaller40` entry point.
2. **Import order.** On Windows the ONNX Runtime distribution is `onnxruntime-windowsml`, which brings DirectML.
   `import skellytracker` sets `ORT_DISABLE_TELEMETRY=1`. No freemocap module imports `onnxruntime` before
   skellytracker.
3. **Version.** `freemocap.__version__` is SemVer with no leading `v`, for example `2.0.0-alpha.25`. A change of
   the version form changes each reader of it in the same commit.
4. **Build identity.** `source_identity()` in `freemocap/system/certify/report_file.py` gives `package.commit`,
   `package.tree_modified` and the `commit` of the `app` block. It reads them one time, at the first call:
   - When `BUILD_GIT_SHA` of `freemocap/build_info.py` is 40 hex digits (a CI build), the values are
     `BUILD_GIT_SHA` and `BUILD_TREE_MODIFIED`. freemocap does not call git.
   - Else, when the app is not frozen and a `.git` is beside the package folder (a source checkout), the commit is
     `git rev-parse HEAD`. `tree_modified` is `true` when `git status --porcelain --untracked-files=no` gives
     output, else `false`. This is the test of the installer workflow. A change to a tracked file counts. An
     untracked file does not count.
   - Else, and when git is not found, fails or takes more than 5 s, the values are `None`. certify does not stop.

   The workflow must compute `BUILD_TREE_MODIFIED` with that test before it writes `build_info.py`, because that
   write makes the tree dirty. The value in the repository stays `None`. Each git call has an argument list and no
   shell, and the report holds no path.
5. **Hardware facts.** skellytracker is the only home of the hardware facts and the live metrics. The anonymous
   `app_opened` ping stays in freemocap (`freemocap/system/telemetry/telemetry.py`). It takes its facts from
   `probe_host()` and `probe_environment().python.version` of skellytracker. `load_snapshot()` of
   `freemocap/tools/machine_benchmarks.py` uses `LiveSampler`, and its load average is `load_average_1m`.
6. **psutil.** freemocap imports `psutil` directly, so `pyproject.toml` must declare it.
7. **UTF-8 output.** `freemocap/__main__.py` sets stdout and stderr to UTF-8 before each other import. A frozen
   app ignores `PYTHONUTF8` and `PYTHONIOENCODING`. skellylogs does not change for this.

## Reason

- The owner wants a v2.0.0 prerelease that people run from a git clone with `uv run`, with no installer, to
  collect certify reports. With H3ZJ, `tree_modified` was `None` outside CI, so each such report had
  `modified-tree` and did not count as evidence.
- One test of the tree for CI and for a checkout gives the same meaning to `tree_modified: false` on both paths.
- The skellycertify report format needs SemVer with no prefix and a 40-hex commit for a report that is valid as
  evidence.
- One owner of ONNX Runtime and of the hardware probe prevents two copies of the EP rules and of the probe code.
- The installed `onnxruntime` files were the same set before and after the move to the hook of skellytracker
  (36 files under `onnxruntime`, `windowsml`, `onnx` and their metadata).
- With piped stdout, the cp1252 console printed `UnicodeEncodeError` logging errors in the frozen app.

## Consequences

- A run from a clean checkout at a pushed commit has no `no-commit` and no `modified-tree`. `commit-not-public`
  ([ADR-8BP8](8BP8-report-file-and-format-1-10-0.md) item 11) keeps its meaning.
- An untracked file, for example a new module that is not added, does not make `tree_modified` `true`. A
  developer must add or remove such files before a run that must count.
- A run with a tracked change keeps `modified-tree`. The UI shows that "not valid as evidence" as the expected
  state of a development build, not as a failed check.
- The telemetry `app_version` changed its spelling with the version change.
- A frozen build from editable sibling installs does not start, because PyInstaller does not see skellycam and
  skellylogs there. This blocks release builds. [open-work.md](../open-work.md) lists it.

## Evidence

- Code facts: `source_identity()` in `freemocap/system/certify/report_file.py` and `_identity()` in
  `freemocap/certification.py`. The tests in `freemocap/tests/test_certify_report_file.py` cover a clean
  checkout, a tracked change, an untracked file, no git, a timeout, a failed git, no `.git`, a frozen app and a CI
  build.
- On 2026-12-04, a clean clone of `eab14806` gave `tree_modified: false` and no reason. After one tracked change
  it gave `true` and `modified-tree`.

## Alternatives rejected

- **Untracked files count, as in skellytracker** (`--untracked-files=normal`). Then a checkout and a CI build give
  different meanings to `false`. skellycam reads no git in a checkout (skellycam ADR-0Z6Q item 17).

## Not repeated

- Do not add `onnxruntime` hidden imports or excludes to `freemocap.spec`. The hook of skellytracker owns them.
- Development worker processes still print the cp1252 errors. Their logging setup is in skellycam.
- Look for `.git` beside the package folder, not above it. In an install into a `.venv` inside a checkout, git
  finds the checkout above, and its commit is not the commit of the installed code.

## Open work

[open-work.md](../open-work.md)
