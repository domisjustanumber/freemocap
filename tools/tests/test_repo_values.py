"""The values of this repository in kit.toml that a decision of this repository fixes (ADR-J18H).

The kit tests do not check them, because each repository has its own values.
"""

from __future__ import annotations

from pathlib import Path

import check_camera_media as ccm
import check_decision_log as cdl
import check_links as cl
import check_private_data as cpd


def test_the_pr_branch_is_development() -> None:
    """Pull requests go against `development` (ADR-2VH5): an entry there wins a collision."""
    assert cdl.TARGET_BRANCH == "development"


def test_the_three_module_logs() -> None:
    assert cdl.LOG_DIRS == (Path("decisions"), Path("freemocap/decisions"), Path("freemocap-ui/decisions"), Path("research/decisions"))


def test_the_limits_are_the_kit_defaults() -> None:
    assert (cdl.INDEX_LIMIT, cdl.ENTRY_LIMIT, cdl.READ_PATH_LIMIT) == (14_000, 6_000, 220_000)


def test_the_allowed_addresses_of_the_private_data_check() -> None:
    assert cpd.ALLOWED_EMAILS == {"noreply@anthropic.com", "info@freemocap.org"}
    assert cpd.ALLOWED_LINES == {}


def test_a_package_lock_file_is_skipped() -> None:
    """The npm lock files of this repository hold the addresses of third-party package authors."""
    assert "package-lock.json".endswith(cpd.SKIPPED_SUFFIXES)


def test_there_are_no_golden_paths() -> None:
    assert ccm.GOLDEN_PATHS == ()


def test_the_docs_of_the_link_check() -> None:
    assert (cl.DOC_PATHS, cl.SKIPPED_FOLDERS) == ((".claude/skills/", "specs/", "notes/"), ())
