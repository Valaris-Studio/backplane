# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from __future__ import annotations

import json

import httpx
from mcp.server.fastmcp import Context

from valaris_mcp.deprecation import deprecated_tool
from valaris_mcp.errors import api_error_payload, handle_api_errors
from valaris_mcp.server import AppContext, mcp

MAX_SKILL_FILE_CHARS = 6000
_TRUNCATION_SUFFIX = "… [truncated]"
HISTORY_PAGE_SIZE = 20
_STALE_BASE_VERSION = "stale_base_version"
# The backend's refusal of a proposal from a person's key.
_USE_SAVE_SKILL = "use_save_skill"
_SENT_THROUGH_SAVE_SKILL_HINT = (
    "Proposals are for runners, so this went through save_skill; call save_skill next time."
)
# A proposal is the whole bundle, a save on base_version only what changed.
_UNSENT_FILES_KEPT_HINT = (
    " With base_version, files not sent are kept: drop them with save_skill's delete_paths."
)
_AWAITING_APPROVAL_HINT = (
    "Nothing is published yet: a workspace member with skill rights must "
    "approve it. Do NOT wait or poll for the decision; continue your work. "
    "Once approved, the skill reaches future runs automatically."
)


def _given(**optional_fields) -> dict:
    return {key: value for key, value in optional_fields.items() if value is not None}


def _listed_file(file: dict) -> dict:
    if file.get("binary"):
        return {
            key: value
            for key, value in file.items()
            if key not in ("content", "content_base64")
        }
    content = file.get("content", "")
    if len(content) <= MAX_SKILL_FILE_CHARS:
        return file
    return {
        **file,
        "content": content[:MAX_SKILL_FILE_CHARS] + _TRUNCATION_SUFFIX,
        "truncated": True,
    }


def _history_entry(version: dict) -> dict:
    provenance = version.get("provenance") or {}
    return {
        "version": version.get("version"),
        "status": version.get("status"),
        "author": provenance.get("agent_name") or provenance.get("user_name"),
        "credential_kind": provenance.get("authentication_method"),
        "reason": version.get("reason"),
        "created_at": version.get("created_at"),
        "restored_from_version": provenance.get("restored_from_version"),
    }


def _save_hint(saved: dict, base_version: int | None) -> str:
    status = saved.get("status")
    if status == "pending_review":
        return f"Saved as a proposal. {_AWAITING_APPROVAL_HINT}"
    if status == "unchanged":
        return "Nothing changed: the latest published version already has these files."
    published = f"Published as version {saved.get('version')}."
    if base_version is None:
        return published
    return f"{published} To undo, call restore_skill with version={base_version}."


@mcp.tool()
@handle_api_errors
async def list_skills(
    workspace_slug: str,
    board_id: str | None = None,
    include_archived: bool = False,
    ctx: Context = None,
) -> str:
    """List workspace skills, or a board's effective set (board_id): metadata and declared toolsets, no files. See docs.

    Args:
        board_id: Board UUID or slug.
        include_archived: Include archived skills (workspace listing only).
    """
    app: AppContext = ctx.request_context.lifespan_context
    client = app.client
    if board_id is not None:
        path = f"{client.board(workspace_slug, board_id)}/skills"
    else:
        path = f"{client.ws(workspace_slug)}/skills"
        if include_archived:
            path += "?include_archived=true"
    result = await client.get(path)
    skills = result.get("skills", [])
    return json.dumps(
        {
            "skills": skills,
            "count": len(skills),
            "_hint": (
                "Listings are metadata-only. Call get_skill(workspace_slug, slug) "
                "to fetch a skill's files, then write each one verbatim into your "
                "local skills dir to install it."
            ),
        },
        indent=2,
        default=str,
    )


@mcp.tool()
@handle_api_errors
async def get_skill(
    workspace_slug: str,
    slug: str,
    version: int | None = None,
    file_path: str | None = None,
    history: bool = False,
    before_version: int | None = None,
    diff_from: int | None = None,
    ctx: Context = None,
) -> str:
    """Fetch a skill version's files verbatim and its declared toolsets, or its history or a diff; file_path returns one long file whole. See docs.

    Args:
        slug: Skill slug.
        version: Omit for the latest published; pass explicitly for a draft.
        file_path: Return this one file in full.
        history: List versions, newest first.
        before_version: Next history page.
        diff_from: Diff this version to `version`.
    """
    app: AppContext = ctx.request_context.lifespan_context
    client = app.client
    base = f"{client.ws(workspace_slug)}/skills/{slug}"
    if history:
        page = await client.get(
            f"{base}/versions", limit=HISTORY_PAGE_SIZE, **_given(before_version=before_version)
        )
        return json.dumps(
            {
                "versions": [_history_entry(version) for version in page.get("items", [])],
                "next_before_version": page.get("next_before_version"),
                "_hint": (
                    "Newest first. Pass next_before_version as before_version for "
                    "older versions; diff_from compares two of them."
                ),
            },
            indent=2,
            default=str,
        )
    if version is None:
        detail = await client.get(base)
        version = detail.get("latest_published_version")
        if version is None:
            return json.dumps(
                {
                    "skill": {
                        key: detail.get(key)
                        for key in (
                            "id",
                            "slug",
                            "name",
                            "description",
                            "latest_published_version",
                            "origin",
                            "toolsets",
                            "lint_warnings",
                        )
                    },
                    "files": [],
                    "_hint": (
                        "This skill has no published version yet. Fetch a draft "
                        "by passing version explicitly."
                    ),
                },
                indent=2,
                default=str,
            )
    if diff_from is not None:
        diff = dict(await client.get(f"{base}/diff", from_version=diff_from, to_version=version))
        diff["_hint"] = (
            "before is the file at from_version, after at to_version; null means absent."
        )
        return json.dumps(diff, indent=2, default=str)
    version_path = f"{base}/versions/{version}"
    # The backend answers 409 to a read of a binary-bearing version that names no mode.
    result = dict(await client.get(version_path, binary="manifest"))
    files = result.get("files", [])
    if file_path is not None:
        matched = [file for file in files if file.get("path") == file_path]
        if not matched:
            available = ", ".join(file.get("path", "") for file in files)
            result["files"] = []
            result["_hint"] = (
                f"No file '{file_path}' in this version. Available files: {available}"
            )
            return json.dumps(result, indent=2, default=str)
        if matched[0].get("binary"):
            # Bytes are fetched only for the one file asked for, never the whole bundle.
            with_bytes = await client.get(version_path, binary="base64")
            result["files"] = [
                file for file in with_bytes.get("files", []) if file.get("path") == file_path
            ]
            result["_hint"] = (
                "Binary file returned whole in content_base64. Base64-decode it to "
                "this path in your local skills dir (base64 -d); never retype it."
            )
            return json.dumps(result, indent=2, default=str)
        result["files"] = matched
        result["_hint"] = (
            "Full file content returned. Write it verbatim into your local skills dir."
        )
        return json.dumps(result, indent=2, default=str)
    result["files"] = [_listed_file(file) for file in files]
    truncated_count = sum(1 for file in result["files"] if file.get("truncated"))
    if truncated_count:
        result["_files_truncated"] = truncated_count
        result["_hint"] = (
            f"{truncated_count} file(s) exceeded {MAX_SKILL_FILE_CHARS} chars and "
            "were truncated — re-fetch each one in full with file_path."
        )
    else:
        result["_hint"] = (
            "Write each file verbatim into your local skills dir to install this skill."
        )
    return json.dumps(result, indent=2, default=str)


@mcp.tool()
@handle_api_errors
async def save_skill(
    workspace_slug: str,
    slug: str,
    files: list[dict],
    reason: str | None = None,
    base_version: int | None = None,
    delete_paths: list[str] | None = None,
    board_id: str | None = None,
    ctx: Context = None,
) -> str:
    """Create a skill or save a new version of one. With skill rights it publishes directly; a runner's save waits for approval. See docs.

    Args:
        slug: Skill slug to create or version.
        files: [{"path", "content" or "content_base64", "executable"?}] to add or replace, verbatim.
        reason: Why the skill changed; shown in its history.
        base_version: Version this change was made on, from get_skill; omit for a new skill.
        delete_paths: Paths to drop from base_version.
        board_id: Board UUID; a runner must pass it.
    """
    app: AppContext = ctx.request_context.lifespan_context
    saved = await _save(
        app.client,
        workspace_slug,
        slug,
        files,
        reason=reason,
        base_version=base_version,
        delete_paths=delete_paths,
        board_id=board_id,
    )
    return json.dumps(saved, indent=2, default=str)


async def _save(
    client,
    workspace_slug: str,
    slug: str,
    files: list[dict],
    *,
    reason: str | None,
    base_version: int | None,
    delete_paths: list[str] | None,
    board_id: str | None,
) -> dict:
    """The save outcome or its stale-base refusal, each with its `_hint`;
    any other refusal raises."""
    body = {
        "files": files,
        **_given(
            reason=reason,
            base_version=base_version,
            delete_paths=delete_paths,
            board_id=board_id,
        ),
    }
    try:
        saved = dict(await client.post(f"{client.ws(workspace_slug)}/skills/{slug}/save", body))
    except httpx.HTTPStatusError as error:
        refusal = api_error_payload(error)
        if refusal.get("error_code") != _STALE_BASE_VERSION:
            raise
        context = error.response.json().get("context") or {}
        refusal["current_version"] = context.get("current_version")
        refusal["_hint"] = (
            "The skill changed since base_version. Call get_skill again, reapply "
            "your change to the current files and save with the new base_version."
        )
        return refusal
    saved["_hint"] = _save_hint(saved, base_version)
    return saved


@mcp.tool()
@handle_api_errors
async def import_skill(
    workspace_slug: str,
    source: str,
    path: str | None = None,
    ref: str | None = None,
    slug: str | None = None,
    exclude: list[str] | None = None,
    ctx: Context = None,
) -> str:
    """Import a skill from a public GitHub repo as an unpublished draft. Without path it only lists candidates.

    Args:
        source: owner/repo or GitHub URL.
        path: Skill directory; "." is the repo root.
        ref: Branch, tag or commit.
        slug: Target slug.
        exclude: Paths to skip.
    """
    app: AppContext = ctx.request_context.lifespan_context
    client = app.client
    # An absent field is not a null one: the backend refuses a ref or path
    # that disagrees with the URL form of `source`.
    body = {"source": source, **_given(path=path, ref=ref, slug=slug, exclude=exclude)}
    result = await client.post(f"{client.ws(workspace_slug)}/skills/import", body)
    return json.dumps(result, indent=2, default=str)


@mcp.tool()
@handle_api_errors
async def restore_skill(
    workspace_slug: str,
    slug: str,
    version: int,
    reason: str | None = None,
    ctx: Context = None,
) -> str:
    """Republish an earlier published version's files as a new version; nothing is written when they are already the latest. Agent-linked keys are refused. See docs.

    Args:
        slug: Skill slug.
        version: Published version whose files to bring back.
        reason: Why; shown in the skill's history.
    """
    app: AppContext = ctx.request_context.lifespan_context
    client = app.client
    # Only the HTTP status tells a new version (201) from an already-current one (200).
    response = await client.request_raw(
        "POST",
        f"{client.ws(workspace_slug)}/skills/{slug}/versions/{version}/restore",
        json={"reason": reason},
    )
    latest = response.json()
    if response.status_code == httpx.codes.CREATED:
        status = "restored"
        hint = f"Published the files of version {version} as version {latest.get('version')}."
    else:
        status = "unchanged"
        hint = f"Nothing changed: the latest published version already has version {version}'s files."
    return json.dumps(
        {
            "status": status,
            "skill_slug": slug,
            "version": latest.get("version"),
            "restored_from_version": (latest.get("provenance") or {}).get(
                "restored_from_version"
            ),
            "_hint": hint,
        },
        indent=2,
        default=str,
    )


@mcp.tool()
@handle_api_errors
async def propose_skill(
    workspace_slug: str,
    slug: str,
    files: list[dict],
    reason: str | None = None,
    base_version: int | None = None,
    board_id: str | None = None,
    ctx: Context = None,
) -> str:
    """Propose a skill or version as a draft pending approval; nothing is served until approved. Idempotent. See docs.

    Args:
        slug: Skill slug to create or version.
        files: [{"path", "content"}], SKILL.md plus support files, verbatim.
        reason: Why the skill changed.
        base_version: Version this change was made on.
        board_id: Originating board.
    """
    app: AppContext = ctx.request_context.lifespan_context
    client = app.client
    body = {
        "slug": slug,
        "files": files,
        **_given(reason=reason, base_version=base_version, board_id=board_id),
    }
    try:
        result = dict(
            await client.post(f"{client.ws(workspace_slug)}/skills/proposals", body)
        )
    except httpx.HTTPStatusError as error:
        if api_error_payload(error).get("error_code") != _USE_SAVE_SKILL:
            raise
        # A person's key: the same content goes the way save_skill sends it.
        # propose_skill has no delete_paths, so the save deletes nothing.
        saved = await _save(
            client,
            workspace_slug,
            slug,
            files,
            reason=reason,
            base_version=base_version,
            delete_paths=None,
            board_id=board_id,
        )
        sent_through = _SENT_THROUGH_SAVE_SKILL_HINT
        if base_version is not None:
            sent_through += _UNSENT_FILES_KEPT_HINT
        saved["_hint"] = f"{saved['_hint']}\n{sent_through}"
        return json.dumps(saved, indent=2, default=str)
    result["_hint"] = f"Proposal submitted. {_AWAITING_APPROVAL_HINT}"
    return json.dumps(result, indent=2, default=str)


@mcp.tool()
@handle_api_errors
async def set_skill_binding(
    workspace_slug: str,
    board_id: str,
    skill_slug: str,
    enabled: bool | None = None,
    pinned_version: int | None = None,
    clear_pin: bool = False,
    ctx: Context = None,
) -> str:
    """Upsert a board's skill binding: enable/disable, optionally pin a version; omitted fields are unchanged. Agent-linked keys are refused. See docs.

    Args:
        board_id: Board UUID or slug.
        skill_slug: Workspace skill slug.
        enabled: Active on the board.
        pinned_version: Version to pin.
        clear_pin: Remove the pin; exclusive with pinned_version.
    """
    if clear_pin and pinned_version is not None:
        return json.dumps(
            {
                "error": True,
                "message": (
                    "pinned_version and clear_pin are mutually exclusive — "
                    "pass a version to pin, or clear_pin=true to unpin, "
                    "not both."
                ),
            },
            indent=2,
        )
    app: AppContext = ctx.request_context.lifespan_context
    client = app.client
    body: dict = {}
    if enabled is not None:
        body["enabled"] = enabled
    if clear_pin:
        # Explicit null is the REST tri-state's unpin branch; omission means
        # "leave the pin unchanged".
        body["pinned_version"] = None
    elif pinned_version is not None:
        body["pinned_version"] = pinned_version
    result = await client.put(
        f"{client.board(workspace_slug, board_id)}/skills/{skill_slug}", body
    )
    result["_hint"] = (
        "Binding saved. Runners picking up work on this board (e.g. via "
        "next_assignment) now see this skill in the board's effective set."
    )
    return json.dumps(result, indent=2, default=str)


async def _skill_binding_rows(client, workspace_slug: str, board_id: str) -> dict:
    result = await client.get(f"{client.board(workspace_slug, board_id)}/skills/bindings")
    bindings = result.get("bindings", [])
    return {
        "bindings": bindings,
        "count": len(bindings),
        "_hint": (
            "These are raw binding rows — disabled bindings included. For "
            "the board's effective set (what callers actually get), call "
            "list_skills with board_id. Change a row with "
            "set_skill_binding; remove one with remove_skill_binding."
        ),
    }


@mcp.tool()
@handle_api_errors
async def list_skill_bindings_raw(
    workspace_slug: str,
    board_id: str,
    ctx: Context = None,
) -> str:
    """Raw view of a board's skill binding rows, disabled ones included; list_skills(board_id) is the effective set. See docs.

    Args:
        board_id: Board UUID or slug.
    """
    app: AppContext = ctx.request_context.lifespan_context
    result = await _skill_binding_rows(app.client, workspace_slug, board_id)
    return json.dumps(result, indent=2, default=str)


@deprecated_tool()
@handle_api_errors
async def list_skill_bindings(
    workspace_slug: str,
    board_id: str,
    ctx: Context = None,
) -> str:
    """List a board's raw skill binding rows.

    Args:
        board_id: Board UUID or slug.
    """
    app: AppContext = ctx.request_context.lifespan_context
    result = await _skill_binding_rows(app.client, workspace_slug, board_id)
    return json.dumps(result, indent=2, default=str)


@mcp.tool()
@handle_api_errors
async def remove_skill_binding(
    workspace_slug: str,
    board_id: str,
    skill_slug: str,
    ctx: Context = None,
) -> str:
    """Delete a board's skill binding row, pin included; idempotent. Agent-linked keys are refused. See docs.

    Args:
        board_id: Board UUID or slug.
        skill_slug: Bound skill slug.
    """
    app: AppContext = ctx.request_context.lifespan_context
    client = app.client
    await client.delete(
        f"{client.board(workspace_slug, board_id)}/skills/{skill_slug}"
    )
    return json.dumps(
        {
            "removed": True,
            "board_id": board_id,
            "skill_slug": skill_slug,
            "_hint": (
                "Binding removed — the skill is unbound and any version pin is "
                "gone. To merely disable while keeping the pin, use "
                "set_skill_binding with enabled=false instead."
            ),
        },
        indent=2,
        default=str,
    )


@mcp.tool()
@handle_api_errors
async def list_skill_catalog(
    workspace_slug: str,
    ctx: Context = None,
) -> str:
    """List built-in catalog skill bundles, with their declared toolsets, not yet in the workspace library."""
    app: AppContext = ctx.request_context.lifespan_context
    client = app.client
    result = await client.get(f"{client.ws(workspace_slug)}/skill-catalog")
    entries = result.get("entries", [])
    return json.dumps(
        {
            "entries": entries,
            "count": len(entries),
            "_hint": (
                "Copy an entry into the workspace library with "
                "activate_catalog_skill(workspace_slug, catalog_id) — human "
                "sessions only — then bind it to boards with "
                "set_skill_binding."
            ),
        },
        indent=2,
        default=str,
    )


@mcp.tool()
@handle_api_errors
async def activate_catalog_skill(
    workspace_slug: str,
    catalog_id: str,
    ctx: Context = None,
) -> str:
    """Copy a catalog skill into the workspace library as published v1. Human sessions only. Idempotent. See docs.

    Args:
        catalog_id: Catalog entry id, from list_skill_catalog.
    """
    app: AppContext = ctx.request_context.lifespan_context
    client = app.client
    result = dict(
        await client.post(
            f"{client.ws(workspace_slug)}/skill-catalog/{catalog_id}/activate"
        )
    )
    result["_hint"] = (
        "Skill activated into the workspace library as a published version. "
        "Bind it to a board with set_skill_binding so sessions on that board pick it up."
    )
    return json.dumps(result, indent=2, default=str)
