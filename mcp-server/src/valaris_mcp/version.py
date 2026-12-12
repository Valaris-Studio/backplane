# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from __future__ import annotations

from importlib.metadata import PackageNotFoundError
from importlib.metadata import version as _pkg_version


def server_version() -> str:
    # The PyPI distribution is `backplane-mcp` (D5 rename, 2026-07-30);
    # `valaris-mcp` covers pre-rename source checkouts still installed under
    # the old dist name.
    for dist in ("backplane-mcp", "valaris-mcp"):
        try:
            return _pkg_version(dist)
        except PackageNotFoundError:
            continue
    # Running from source without an installed dist is not fatal.
    return "unknown"
