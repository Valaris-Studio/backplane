# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from datetime import datetime, timezone


def now() -> datetime:
    # One seam for every expiry decision in this package, so a test can move
    # time for codes, tokens and connection status together.
    return datetime.now(timezone.utc)
