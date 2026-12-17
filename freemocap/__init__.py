"""A free and open source markerless motion capture system for everyone 💀✨"""

__author__ = """Skelly FreeMoCap"""
__email__ = "info@freemocap.org"
__version__ = "2.0.0-alpha.26"
__description__ = "A free and open source markerless motion capture system for everyone 💀✨"

__package_name__ = "freemocap"
__repo_url__ = f"https://github.com/freemocap/{__package_name__}/"
__repo_issues_url__ = f"{__repo_url__}issues"

import os
# `skellycam.certify_app.app.current()` takes freemocap's values from this module; a spawn child inherits it.
os.environ["SKELLYCAM_CERTIFY_VALUES"] = "freemocap.certify_values"

from beartype.claw import beartype_this_package
beartype_this_package()

# NOTE: logging is configured at app startup (freemocap/__main__.py), NOT at
# import time — imports must stay side effect free (no I/O, no thread spawns).

# Dump a Python traceback on native crashes (segfault / Windows access violation, e.g. 0xC0000005)
# instead of dying silently. Spawned workers re-import this package, so they inherit this too.
# Near-zero steady-state overhead — handlers stay dormant until a fatal signal actually fires.
import faulthandler
faulthandler.enable()


def __getattr__(name: str):
    """`freemocap.certify` and `freemocap.certify_plan` (skellycertify report format, section 9) load
    `freemocap.certification` on first use, so `import freemocap` stays light."""
    if name in ("certify", "certify_plan"):
        from freemocap import certification
        return getattr(certification, name)
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
