# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from datetime import datetime, timezone

from app.exceptions import ValidationError


def as_utc(value: datetime) -> datetime:
    # SQLite hands timestamps back naive; they were written as UTC.
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def as_naive_utc(value: datetime | None) -> datetime | None:
    # Our TIMESTAMP WITHOUT TIME ZONE columns hold UTC. asyncpg refuses a
    # zone-aware value against them, SQLite compares the wall-clock digits
    # without converting, and Python raises comparing naive rows with an aware
    # bound, so convert the instant before dropping the zone.
    if value is None or value.tzinfo is None:
        return value
    return value.astimezone(timezone.utc).replace(tzinfo=None)


def as_naive_utc_filter(value: datetime | None, name: str) -> datetime | None:
    try:
        return as_naive_utc(value)
    except OverflowError:
        # An offset can push a valid date-time's UTC instant past year 1 or 9999.
        raise ValidationError(f"Invalid {name} filter") from None
