# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The backplane-mcp version a Backplane instance recommends stays in step with this package.

backend/app/data/mcp_release.json names the newest version already published
that the platform release was qualified with. A release of this package either
leaves it at the previous version (it is bumped after publishing) or has
already moved it to the current one; anything else tells installs to move to
a version that is not the one shipped beside it.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

from .test_release_metadata import CURRENT_RELEASE, RELEASE_BEFORE_CURRENT

REPO_ROOT = Path(__file__).resolve().parents[2]
RECOMMENDED_RELEASE_PATH = REPO_ROOT / "backend" / "app" / "data" / "mcp_release.json"
RELEASE_VERSION = re.compile(r"^\d+(\.\d+){1,3}$")


def test_backend_recommends_the_current_or_the_previous_release():
    recommended = json.loads(RECOMMENDED_RELEASE_PATH.read_text())["recommended_version"]
    assert RELEASE_VERSION.match(recommended), recommended
    assert recommended in {CURRENT_RELEASE, RELEASE_BEFORE_CURRENT}, recommended
