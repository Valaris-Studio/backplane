# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from datetime import datetime, timedelta, timezone

import pytest

from app.core.time import as_naive_utc, as_naive_utc_filter
from app.exceptions import ValidationError


def test_as_naive_utc_none_passes_through():
    assert as_naive_utc(None) is None


def test_as_naive_utc_naive_passes_through_unchanged():
    naive = datetime(2026, 11, 23, 3, 0, 0, 123456)
    assert as_naive_utc(naive) is naive


def test_as_naive_utc_aware_utc_drops_zone_keeps_instant():
    aware = datetime(2026, 11, 23, 3, 0, 0, 123456, tzinfo=timezone.utc)
    result = as_naive_utc(aware)
    assert result == datetime(2026, 11, 23, 3, 0, 0, 123456)
    assert result.tzinfo is None


def test_as_naive_utc_negative_offset_converts_to_utc():
    aware = datetime(2026, 11, 22, 22, 0, tzinfo=timezone(timedelta(hours=-5)))
    result = as_naive_utc(aware)
    assert result == datetime(2026, 11, 23, 3, 0)
    assert result.tzinfo is None


def test_as_naive_utc_positive_offset_converts_to_utc():
    aware = datetime(2026, 11, 23, 8, 30, tzinfo=timezone(timedelta(hours=5, minutes=30)))
    assert as_naive_utc(aware) == datetime(2026, 11, 23, 3, 0)


OUT_OF_RANGE_INSTANTS = [
    datetime(9999, 12, 31, 23, 59, 59, tzinfo=timezone(timedelta(hours=-5))),
    datetime(1, 1, 1, 0, 0, tzinfo=timezone(timedelta(hours=5))),
]


def test_as_naive_utc_filter_converts_like_as_naive_utc():
    aware = datetime(2026, 11, 22, 22, 0, tzinfo=timezone(timedelta(hours=-5)))
    assert as_naive_utc_filter(aware, "before") == datetime(2026, 11, 23, 3, 0)
    assert as_naive_utc_filter(None, "before") is None


@pytest.mark.parametrize("instant", OUT_OF_RANGE_INSTANTS)
def test_as_naive_utc_filter_without_representable_utc_instant_is_validation_error(
    instant: datetime,
):
    with pytest.raises(ValidationError) as raised:
        as_naive_utc_filter(instant, "before")
    assert raised.value.detail == "Invalid before filter"
