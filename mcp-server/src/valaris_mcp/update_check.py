# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Whether the Backplane instance recommends a newer backplane-mcp, asked once per session.

The instance is the source of the recommendation, not PyPI: GET /me carries
`mcp_update` when this install is behind (the API reads the version from
X-Backplane-MCP-Version). The check never runs at process start and never
delays, fails or raises into a tool call: the first call wakes a task in the
session's task group, and the first successful result after the answer arrives
carries the notice once.
"""
from __future__ import annotations

import json
import logging
from contextlib import asynccontextmanager
from typing import Any

import anyio
import httpx
from mcp.server.lowlevel.server import request_ctx
from mcp.types import CallToolResult, TextContent

from valaris_mcp.catalog import TOOL_META
from valaris_mcp.results import classify_result, result_text

logger = logging.getLogger(__name__)

NOTICE_PREFIX = "[Backplane MCP update]"
CHECK_TIMEOUT_SECONDS = 10.0

HOSTED_SKIP_REASON = (
    "Not checked: this server runs over streamable-http, and the operator who hosts it updates it."
)
NO_SESSION_REASON = "Not checked: no server session is running."
PENDING_REASON = "The update check has not finished yet; call get_server_info again shortly."
HTTP_STATUS_REASON = "The update check failed: Backplane answered HTTP {status}."
UNREACHABLE_REASON = "The update check failed: Backplane could not be reached."
TIMEOUT_REASON = "The update check failed: Backplane did not answer in time."
UNREADABLE_REASON = "The update check failed: Backplane's answer could not be read."
FAILED_REASON = "The update check failed."

# Their own result already carries the notice: whoami returns GET /me
# verbatim, get_server_info its `update` block.
TOOLS_CARRYING_THE_NOTICE = frozenset({"whoami", "get_server_info"})

_NOTICE_INSTALLED = "_valaris_update_notice_installed"


def _unknown(reason: str) -> dict:
    return {"status": "unknown", "reason": reason}


def _update_from_profile(profile: Any) -> dict:
    if not isinstance(profile, dict):
        return _unknown(UNREADABLE_REASON)
    notice = profile.get("mcp_update")
    if notice is None:
        # An absent field too: a backend that predates it recommends nothing.
        return {"status": "current"}
    if not isinstance(notice, dict) or not isinstance(notice.get("message"), str):
        return _unknown(UNREADABLE_REASON)
    return {
        "status": "available",
        "running_version": notice.get("running_version"),
        "recommended_version": notice.get("recommended_version"),
        "message": notice["message"],
    }


class UpdateCheck:
    """One session's update check, and whether its notice reached the agent.

    `running` owns the only task: it waits for the first `request`, makes one
    GET /me bounded by `check_timeout`, and is cancelled with the session.
    Outside `running` (a context built without the lifespan) nothing is fetched.
    """

    def __init__(
        self,
        client: Any,
        *,
        skip_reason: str | None = None,
        append_notices: bool = True,
        check_timeout: float = CHECK_TIMEOUT_SECONDS,
    ) -> None:
        self._client = client
        self._skip_reason = skip_reason
        self.append_notices = append_notices
        self._check_timeout = check_timeout
        self._requested = anyio.Event()
        self._settled = anyio.Event()
        self._running = False
        self._update: dict = _unknown(skip_reason or NO_SESSION_REASON)
        self._notice_delivered = False

    def request(self) -> None:
        self._requested.set()

    async def report(self, *, wait: float) -> dict:
        self.request()
        if self._running and not self._settled.is_set():
            with anyio.move_on_after(wait):
                await self._settled.wait()
        return dict(self._update)

    @property
    def notice_delivered(self) -> bool:
        return self._notice_delivered

    def has_pending_notice(self) -> bool:
        return not self._notice_delivered and self._update["status"] == "available"

    def take_notice(self) -> str | None:
        if not self.has_pending_notice():
            return None
        self._notice_delivered = True
        return f"{NOTICE_PREFIX} {self._update['message']}"

    def mark_delivered(self) -> None:
        self._notice_delivered = True

    @asynccontextmanager
    async def running(self):
        if self._skip_reason is not None:
            yield self
            return
        lifespan_error: Exception | None = None
        async with anyio.create_task_group() as tasks:
            self._update = _unknown(PENDING_REASON)
            self._running = True
            tasks.start_soon(self._check_once_requested)
            try:
                yield self
            except Exception as exc:
                # Raised again below, outside the task group, so callers see
                # their own exception rather than an ExceptionGroup.
                lifespan_error = exc
            finally:
                self._running = False
                tasks.cancel_scope.cancel()
        if lifespan_error is not None:
            raise lifespan_error

    async def _check_once_requested(self) -> None:
        await self._requested.wait()
        self._update = await self._fetch_update()
        self._settled.set()

    async def _fetch_update(self) -> dict:
        with anyio.move_on_after(self._check_timeout):
            try:
                return _update_from_profile(await self._client.get("/me"))
            except httpx.HTTPStatusError as exc:
                status = exc.response.status_code
                logger.debug("update check: GET /me answered %d", status)
                return _unknown(HTTP_STATUS_REASON.format(status=status))
            except httpx.TimeoutException:
                logger.debug("update check: GET /me timed out")
                return _unknown(TIMEOUT_REASON)
            except httpx.TransportError as exc:
                logger.debug("update check: backend unreachable: %s", exc)
                return _unknown(UNREACHABLE_REASON)
            except Exception:
                logger.debug("update check failed", exc_info=True)
                return _unknown(FAILED_REASON)
        logger.debug("update check: no answer within %.0fs", self._check_timeout)
        return _unknown(TIMEOUT_REASON)


def _current_check(installed: UpdateCheck) -> UpdateCheck | None:
    # Per session, like the recorder: under streamable-http every session runs
    # its own lifespan against the one shared tool manager. No request (direct
    # calls) → the install-time check; a request whose session has no check → none.
    try:
        lifespan_context = request_ctx.get().lifespan_context
    except LookupError:
        return installed
    return getattr(lifespan_context, "update_check", None)


def _failed(result: Any) -> bool:
    if isinstance(result, CallToolResult) and result.isError:
        return True
    return classify_result(result_text(result))[0] == "failed"


def _body_carries_the_notice(name: str, result: Any) -> bool:
    try:
        body = json.loads(result_text(result) or "")
    except (ValueError, RecursionError):
        return False
    if not isinstance(body, dict):
        return False
    if name == "whoami":
        return isinstance(body.get("mcp_update"), dict)
    update = body.get("update")
    return isinstance(update, dict) and update.get("status") == "available"


def _with_text_block(result: Any, text: str) -> Any:
    block = TextContent(type="text", text=text)
    if isinstance(result, CallToolResult):
        return result.model_copy(update={"content": [*result.content, block]})
    if isinstance(result, tuple):
        content, structured = result
        return [*content, block], structured
    return [*result, block]


def _can_carry_a_block(result: Any) -> bool:
    # A raw value comes only from a direct manager call with convert_result=False.
    return isinstance(result, (CallToolResult, list)) or (
        isinstance(result, tuple) and len(result) == 2
    )


def _deliver_notice(check: UpdateCheck, name: str, result: Any) -> Any:
    # Cheap checks first: once the notice is out (or there is none) no result is parsed.
    if name in TOOLS_CARRYING_THE_NOTICE:
        # Counted even before the check settles: the body came from the same backend.
        if (
            not check.notice_delivered
            and not _failed(result)
            and _body_carries_the_notice(name, result)
        ):
            check.mark_delivered()
        return result
    meta = TOOL_META.get(name)
    if not check.append_notices or (meta is not None and meta.private):
        return result
    if not check.has_pending_notice() or not _can_carry_a_block(result) or _failed(result):
        return result
    notice = check.take_notice()
    return result if notice is None else _with_text_block(result, notice)


def install_update_notice(server: Any, check: UpdateCheck) -> None:
    """Wake the session's update check on every tool call and put its notice on one result.

    Installed after `install_tracking`, so it is the outermost wrapper: the
    recorder has already summarised the tool's own result when a notice is
    added. Installed at most once per tool manager, the check resolved per
    request, for the same reason as `install_tracking`.
    """
    manager = server._tool_manager
    if getattr(manager, _NOTICE_INSTALLED, False):
        return
    setattr(manager, _NOTICE_INSTALLED, True)
    original = manager.call_tool

    async def with_update_notice(name, arguments, **kwargs):
        current = _current_check(check)
        if current is not None:
            current.request()
        result = await original(name, arguments, **kwargs)
        if current is None:
            return result
        try:
            return _deliver_notice(current, name, result)
        except Exception:
            logger.debug("update notice skipped for %s", name, exc_info=True)
            return result

    manager.call_tool = with_update_notice
