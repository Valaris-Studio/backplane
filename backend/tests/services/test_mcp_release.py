# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import json
import logging
import uuid
from pathlib import Path

import pytest

from app.config import settings
from app.services import mcp_release
from app.services.mcp_release import (
    FIRST_VERSION_REPORTING_RELEASE,
    MCP_VERSION_HEADER,
    is_behind,
    parse_release_version,
    recommended_version,
    reported_version_token,
    update_notice,
)

RELEASE_FILE = (
    Path(mcp_release.__file__).resolve().parents[1] / "data" / "mcp_release.json"
)


def test_release_file_recommends_a_release_version():
    recommended = json.loads(RELEASE_FILE.read_text())["recommended_version"]
    assert parse_release_version(recommended) is not None


def test_header_and_first_reporting_release_are_the_shared_names():
    assert MCP_VERSION_HEADER == "X-Backplane-MCP-Version"
    assert FIRST_VERSION_REPORTING_RELEASE == "0.10.5"


@pytest.mark.parametrize(
    ("value", "parsed"),
    [
        ("0.10.4", (0, 10, 4, 0)),
        ("1.2", (1, 2, 0, 0)),
        ("1.2.3.4", (1, 2, 3, 4)),
        ("1", None),
        ("1.2.3.4.5", None),
        ("0.10.5rc1", None),
        ("0.10.5-dev", None),
        ("v0.10.5", None),
        ("unknown", None),
        ("", None),
        ("0.10.5\n", None),
        (None, None),
        ("123456789.1", (123456789, 1, 0, 0)),
        ("1234567890.1", None),
        # Past Python's 4300-digit int() limit: must be refused, not raised.
        ("0." + "1" * 4400, None),
        ("1." + "0" * 40, None),
    ],
)
def test_parse_release_version_accepts_numeric_releases_only(value, parsed):
    assert parse_release_version(value) == parsed


def test_is_behind_never_raises_on_a_huge_numeric_header():
    huge = "0." + "1" * 4400
    assert is_behind(huge, "0.10.5") is False
    assert update_notice(huge, "0.10.5") is None


@pytest.mark.parametrize(
    ("reported", "recommended", "behind"),
    [
        # Numeric per component, never string order.
        ("0.10.4", "0.10.5", True),
        ("0.9.12", "0.10.4", True),
        ("0.10.5", "0.10.5", False),
        ("0.10.6", "0.10.5", False),
        ("0.10.10", "0.10.9", False),
        ("0.10", "0.10.0", False),
        # Present but not a release (source checkout, pre-release, garbage).
        ("unknown", "0.10.5", False),
        ("0.10.5rc1", "0.10.6", False),
        ("garbage", "0.10.5", False),
        # A server that cannot report is behind only once the recommendation
        # is a release that does report.
        (None, "0.10.4", False),
        (None, "0.10.5", True),
        (None, "0.11.0", True),
        # No usable recommendation: nothing is behind.
        ("0.10.4", None, False),
        (None, None, False),
        ("0.10.4", "not-a-version", False),
    ],
)
def test_is_behind_follows_the_rule_table(reported, recommended, behind):
    assert is_behind(reported, recommended) is behind


def test_update_notice_for_a_reporting_server_names_both_versions():
    notice = update_notice("0.10.4", "0.10.5")

    assert notice is not None
    assert notice.running_version == "0.10.4"
    assert notice.recommended_version == "0.10.5"
    assert notice.message == (
        "Backplane MCP 0.10.4 is running; this Backplane recommends 0.10.5. "
        "To update: in the MCP client configuration that launches this server, "
        "change only the package to backplane-mcp==0.10.5 and keep every other "
        "argument and environment variable (a plain uvx entry's args become "
        '["backplane-mcp==0.10.5"]), then ask the person to restart or reconnect '
        "the MCP server and start a new session. Tell the person about this update."
    )


def test_update_notice_for_older_server_keeps_the_same_instructions():
    reporting = update_notice("0.10.4", "0.10.5").message
    older = update_notice(None, "0.10.5").message

    assert older == (
        "An older Backplane MCP server (before 0.10.5) is running; "
        + reporting.split("; ", 1)[1]
    )


def test_update_notice_for_a_server_that_cannot_report_says_older():
    notice = update_notice(None, "0.10.5")

    assert notice is not None
    assert notice.running_version is None
    assert notice.message.startswith(
        "An older Backplane MCP server (before 0.10.5) is running; "
        "this Backplane recommends 0.10.5. To update:"
    )


def test_update_notice_is_none_when_not_behind():
    assert update_notice("0.10.5", "0.10.5") is None
    assert update_notice(None, "0.10.4") is None
    assert update_notice("unknown", "0.10.5") is None


def test_update_notice_message_has_no_em_or_en_dash():
    for running in ("0.10.4", None):
        message = update_notice(running, "0.10.5").message
        assert chr(0x2014) not in message
        assert chr(0x2013) not in message


@pytest.mark.parametrize(
    ("raw", "stored"),
    [
        ("0.10.5", "0.10.5"),
        ("unknown", "unknown"),
        ("0.10.5+local.1", "0.10.5+local.1"),
        ("0.10.5-dev", "0.10.5-dev"),
        ("1" * 32, "1" * 32),
        # Present but not a sane token: a server that DID report, so never
        # NULL (NULL means "before 0.10.5, cannot report").
        ("1" * 33, "unknown"),
        ("0." + "1" * 4400, "unknown"),
        ("0.10.5 beta", "unknown"),
        ("0.10.5\n", "unknown"),
        ("", "unknown"),
        ("<script>", "unknown"),
        ("0.10.5é", "unknown"),
        # No header at all.
        (None, None),
    ],
)
def test_reported_version_token_keeps_three_states_apart(raw, stored):
    assert reported_version_token(raw) == stored


def test_recommended_version_defaults_to_the_release_file(monkeypatch):
    monkeypatch.setattr(settings, "MCP_RECOMMENDED_VERSION", "")
    shipped = json.loads(RELEASE_FILE.read_text())["recommended_version"]
    assert recommended_version() == shipped


@pytest.mark.parametrize("value", ["off", "OFF", " Off "])
def test_recommended_version_off_disables_it(monkeypatch, value):
    monkeypatch.setattr(settings, "MCP_RECOMMENDED_VERSION", value)
    assert recommended_version() is None


def test_recommended_version_setting_overrides_the_file(monkeypatch):
    monkeypatch.setattr(settings, "MCP_RECOMMENDED_VERSION", "0.10.5")
    assert recommended_version() == "0.10.5"


def test_recommended_version_unparsable_setting_is_disabled_and_logged_once(
    monkeypatch, caplog
):
    unusable = f"next-{uuid.uuid4().hex[:8]}"
    monkeypatch.setattr(settings, "MCP_RECOMMENDED_VERSION", unusable)

    with caplog.at_level(logging.WARNING, logger=mcp_release.__name__):
        assert recommended_version() is None
        assert recommended_version() is None

    warnings = [record for record in caplog.records if unusable in record.getMessage()]
    assert len(warnings) == 1
