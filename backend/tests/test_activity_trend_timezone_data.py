# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The activity trend resolves IANA zones in Python. A slim container image is
not guaranteed to carry system zone files, so the data ships as a dependency."""

from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest
from packaging.requirements import Requirement

REQUIREMENTS = Path(__file__).resolve().parents[1] / "requirements.txt"


def _runtime_requirement_names() -> set[str]:
    return {
        Requirement(line.split("#", 1)[0].strip()).name.lower()
        for line in REQUIREMENTS.read_text().splitlines()
        if line.strip() and not line.lstrip().startswith("#")
    }


def test_tzdata_is_a_declared_runtime_requirement():
    assert "tzdata" in _runtime_requirement_names()


@pytest.mark.parametrize(
    ("zone_name", "expected_november_offset_minutes"),
    [
        ("America/New_York", -300),
        ("America/Santiago", -180),
        ("Asia/Kolkata", 330),
        ("UTC", 0),
    ],
)
def test_zoneinfo_resolves_the_zones_the_trend_relies_on(
    zone_name, expected_november_offset_minutes
):
    offset = datetime(2026, 11, 29, 12, 0, tzinfo=ZoneInfo(zone_name)).utcoffset()

    assert offset.total_seconds() // 60 == expected_november_offset_minutes
