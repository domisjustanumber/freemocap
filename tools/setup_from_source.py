# script-purpose: tool (installs FreeMoCap from one clone)
"""Install what `uv sync` does not, for a FreeMoCap that runs from one clone (ADR-V4YS).

Run from the repository root: `uv run --locked python tools/setup_from_source.py`. Run it again after each `git pull`.
1. The skellycam folder next to this clone, at the commit that `uv.lock` pins: the UI links four packages from it.
2. `npm ci` in `freemocap-ui`.
3. The recommended execution provider of this computer, with skellytracker's installer.
It downloads no model file: the app offers them at its first start. It stops when the skellycam folder holds work.
"""
import os
import shutil
import subprocess
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def skellycam_pin(lock_text: str) -> tuple[str, str]:
    """The repository address and the commit of skellycam in `uv.lock`."""
    package = next(row for row in tomllib.loads(lock_text)["package"] if row["name"] == "skellycam")
    source = package["source"].get("git")
    if not source:
        sys.exit("uv.lock takes skellycam from a local folder, so this clone is a development checkout: "
                 "install it as README.md says for that branch.")
    address, commit = source.split("#")
    return address.split("?")[0], commit


def git(folder: Path, *args: str) -> str:
    return subprocess.run(["git", "-C", str(folder), *args], check=True, stdout=subprocess.PIPE, text=True).stdout.strip()


def put_skellycam(folder: Path, address: str, commit: str) -> None:
    """`folder` at `commit`. A folder that this command did not make, or that holds changes, is never touched."""
    if not folder.exists():
        folder.mkdir()
        git(folder, "init", "--quiet")
        git(folder, "remote", "add", "origin", address)
    elif not (folder / ".git").is_dir():
        sys.exit(f"{folder} is not a git clone. Move it away, then run this command again.")
    else:
        head = subprocess.run(["git", "-C", str(folder), "rev-parse", "--verify", "--quiet", "HEAD"],
                              stdout=subprocess.PIPE, text=True).stdout.strip()
        if head == commit:
            return
        # no commit yet: a first download that stopped; a branch or a change: the work of a person
        on_branch = subprocess.run(["git", "-C", str(folder), "symbolic-ref", "--quiet", "HEAD"],
                                   stdout=subprocess.DEVNULL).returncode == 0
        if git(folder, "status", "--porcelain") or (head and on_branch):
            sys.exit(f"{folder} is on a branch or holds changes. Move it away, then run this command again.")
    git(folder, "fetch", "--quiet", "--depth", "1", address, commit)
    git(folder, "-c", "advice.detachedHead=false", "checkout", "--quiet", "--detach", commit)


VC_RUNTIME = "The Microsoft Visual C++ runtime is not installed. Run `winget install Microsoft.VCRedist.2015+.x64`, then run this command again."


def vc_runtime_missing(system32: Path) -> bool:
    """Windows: the Electron download of the UI and the GPU execution providers load these DLLs, and fail with a misleading error without them."""
    return not all((system32 / name).is_file() for name in ("msvcp140.dll", "vcruntime140.dll"))


def main() -> None:
    if sys.platform == "win32" and vc_runtime_missing(Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32"):
        sys.exit(VC_RUNTIME)
    print("1 of 3: the skellycam folder", flush=True)
    put_skellycam(ROOT.parent / "skellycam", *skellycam_pin((ROOT / "uv.lock").read_text(encoding="utf-8")))
    print("2 of 3: the UI packages", flush=True)
    npm = shutil.which("npm") or sys.exit("npm is not installed. Install Node.js 22 or later, then run this command again.")
    subprocess.run([npm, "ci"], cwd=ROOT / "freemocap-ui", check=True)
    print("3 of 3: the recommended execution provider", flush=True)
    installer = shutil.which("skellytracker-eps", path=str(Path(sys.executable).parent))
    if subprocess.run([installer or "skellytracker-eps", "install", "--recommended", "--yes"]).returncode:
        print("The execution provider did not install. FreeMoCap still runs on the processor. "
              "Run this command again to try again.")
        sys.exit(1)
    print("Done. README.md says how to start FreeMoCap.")


if __name__ == "__main__":
    main()
