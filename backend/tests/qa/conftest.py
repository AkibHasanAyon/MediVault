"""
QA regression suite (authorization matrix + functional/clinical checks against docs/PRD.md).

Every test asserts the *required* behaviour. Tests for defects that are still open are listed
in known_failures.txt and marked xfail(strict=True), so:
  - the suite stays green while defects are open,
  - fixing a defect turns its test into an XPASS failure until its line is removed.
"""
from pathlib import Path

import pytest

_KNOWN_FAILURES_FILE = Path(__file__).with_name("known_failures.txt")


def _load_known_failures():
    ids = set()
    for line in _KNOWN_FAILURES_FILE.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#"):
            ids.add(line)
    return ids


def pytest_collection_modifyitems(config, items):
    known = _load_known_failures()
    marker = pytest.mark.xfail(strict=True, reason="known open defect (tests/qa/known_failures.txt)")
    for item in items:
        nodeid = item.nodeid.replace("\\", "/")
        if "tests/qa/" not in nodeid:
            continue
        if nodeid.split("tests/qa/", 1)[1] in known:
            item.add_marker(marker)
