# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Skill registry + authority — no intelligence.

Backplane stores SKILL.md bundles verbatim and answers "which skills, which
version" for a board; it never executes, renders, or interprets a skill. The
SKILL.md format is an open standard: `name` and `description` in the
frontmatter are required (and mirrored to the skill row as the authoritative
source), every other key passes through untouched — Backplane defines exactly
ONE key of its own, `toolsets` (see manifest.py): the optional list of MCP
toolset ids the playbook plays in. Toolsets enforce, skills guide — the
declaration never restricts tools client-side; it lets the platform lint the
prose against the hand and flag a board whose loop grant cannot cover it.
"""

import base64
import hashlib
import json
import logging
import math
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Literal

from sqlalchemy import func, null
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.exceptions import (
    ConflictError,
    ForbiddenError,
    PayloadTooLargeError,
    ResourceNotFoundError,
    ValidationError,
)
from app.models.activity import ActivityAction, ActivityEntityType
from app.models.approvals.approval import ApprovalCategory, ApprovalStatus
from app.models.kanban.board import Board
from app.models.skills.skill import (
    MAX_SKILL_FILE_BYTES,
    BoardSkill,
    Skill,
    SkillVersion,
    SkillVersionStatus,
)
from app.models.workspace import WorkspaceRole
from app.repositories.approvals.approval import ApprovalRepository
from app.repositories.kanban.board import BoardRepository
from app.repositories.skills.skill import (
    BoardSkillRepository,
    SkillBlobRepository,
    SkillRepository,
    SkillAuditEventRepository,
    SkillVersionRepository,
)
from app.schemas.approvals.approval import ApprovalCreate
from app.schemas.skills.skill_import import ImportedSkillSourceRead
from app.schemas.skills.skill import (
    BoardSkillBindingPut,
    BoardSkillBindingRow,
    EffectiveSkillRead,
    SkillCreate,
    SkillFile,
    SkillFileRead,
    SkillListItem,
    SkillProposalCreate,
    SkillRead,
    SkillSave,
    SkillSaveFile,
    SkillSaveRead,
    SkillVersionDetailRead,
    SkillVersionRead,
)
from app.services.activity import ActivityService
from app.services.approvals.approval import ApprovalService
from app.services.loop_config_validation import LOOP_CONFIG_DEFAULTS
from app.services.skills.catalog import get_catalog_entry
from app.services.skills.file_entries import (
    blob_digest,
    blob_digests,
    entry_sha256,
    entry_size,
    is_binary,
    is_executable,
    normalise_file,
    text_content,
)
from app.services.skills.manifest import (
    SkillManifest,
    lint_prose_against_toolsets,
    parse_manifest,
)
from app.services.skills.toolsets import known_toolset_ids, tools_for_known
from app.services.skills_policy import role_may_write_skills
from app.utils import slugify

__all__ = [
    "SkillManifest",
    "SkillService",
    "compute_content_hash",
    "lint_prose_against_toolsets",
    "parse_manifest",
    "skill_toolsets",
    "validate_manifest",
]

logger = logging.getLogger(__name__)

MAX_FILES = 128
MAX_FILE_BYTES = MAX_SKILL_FILE_BYTES
# Text and binary files together, counted in the files' own bytes.
MAX_BUNDLE_BYTES = 8 * 1024 * 1024


def _longest_base64_length(byte_count: int) -> int:
    return 4 * math.ceil(byte_count / 3)


MAX_FILE_BASE64_CHARS = _longest_base64_length(MAX_FILE_BYTES)
# Twice what a full bundle can measure: a near miss is still decoded and told
# its exact size by the rails, while nothing far larger is ever decoded.
MAX_SENT_CHARS_BEFORE_DECODING = 2 * _longest_base64_length(MAX_BUNDLE_BYTES)
MANIFEST_PATH = "SKILL.md"
MCP_TOOL_PREFIX = "mcp__valaris__"
STALE_BASE_ERROR_CODE = "stale_base_version"
VERSION_NUMBER_TAKEN_ERROR_CODE = "skill_version_number_taken"
SKILL_ALREADY_EXISTS_ERROR_CODE = "skill_already_exists"
NO_SKILL_RIGHTS_MESSAGE = "You do not have skill rights in this workspace"
BINARY_FILES_NEED_NEWER_CLIENT_ERROR_CODE = "binary_files_need_newer_client"
VERSION_NOT_DRAFT_ERROR_CODE = "skill_version_not_draft"
ARCHIVED_DRAFT_KEPT_ERROR_CODE = "archived_skill_draft_kept"
UPSTREAM_CHECK_SUPERSEDED_ERROR_CODE = "upstream_check_superseded"
# MCP clients branch on this code to retry a person's proposal through save.
USE_SAVE_SKILL_ERROR_CODE = "use_save_skill"
SAVE_SKILL_MIN_MCP_VERSION = "0.10.0"
BinaryFilesAs = Literal["manifest", "base64"]
# How each database words a violation of the (skill_id, version) unique
# constraint: Postgres names the constraint, SQLite only the columns.
VERSION_NUMBER_COLLISION_WORDINGS = (
    "uq_skill_versions_skill_version",
    "UNIQUE constraint failed: skill_versions.skill_id, skill_versions.version",
)
# The same pair for the (workspace_id, slug) unique constraint.
SKILL_SLUG_COLLISION_WORDINGS = (
    "uq_skills_workspace_slug",
    "UNIQUE constraint failed: skills.workspace_id, skills.slug",
)
API_KEY_AUTHENTICATION = "api_key"
# The activity contract types the diff pair as numbers; version numbers start
# at 1, so 0 says a first publish replaced nothing.
NO_REPLACED_VERSION = 0


def compute_content_hash(files: list[dict]) -> str:
    """sha256 over the canonical bundle JSON: entries sorted by path,
    sort_keys, compact separators — so hash equality means byte equality of
    the bundle regardless of upload order."""
    canonical = json.dumps(
        sorted(files, key=lambda f: f["path"]),
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(canonical.encode()).hexdigest()


def is_behind_latest_published(skill: Skill, version_number: int | None) -> bool:
    """No number (an omitted base) is never behind, and neither is one ahead
    of the latest (a draft built on a draft)."""
    latest = skill.latest_published_version
    return (
        version_number is not None and latest is not None and version_number < latest
    )


def _stale_base_conflict(skill: Skill) -> ConflictError:
    latest = skill.latest_published_version
    return ConflictError(
        f"Skill {skill.slug} has moved on to version {latest}; rebase the "
        "change on the current version",
        error_code=STALE_BASE_ERROR_CODE,
        context={"current_version": latest},
    )


class _SkillSlugTaken(Exception):
    """Another caller committed this slug between the lookup that found it
    free and the INSERT."""


def _created_while_saving_conflict(slug: str) -> ConflictError:
    return ConflictError(
        f"Skill {slug} was created while this save was in flight; "
        "read the skill, then save again with base_version set to "
        "the version you read",
        error_code=SKILL_ALREADY_EXISTS_ERROR_CODE,
    )


def _base_refusal(
    skill: Skill | None, latest: SkillVersion | None, base_version: int | None
) -> ValidationError | ConflictError | None:
    """Why a save may not build on the base it names, if it may not."""
    if skill is None or latest is None:
        return None
    if base_version is None:
        return ValidationError(
            f"Skill {skill.slug} already exists: read it first, then save with "
            "base_version set to the version you read (the latest "
            f"published is {latest.version})"
        )
    if is_behind_latest_published(skill, base_version):
        return _stale_base_conflict(skill)
    return None


def ensure_base_is_current(skill: Skill, base_version: int | None) -> None:
    """Refuse an edit written against a version that is no longer the latest
    published one."""
    if is_behind_latest_published(skill, base_version):
        raise _stale_base_conflict(skill)


def ensure_publication_is_current(skill: Skill, version: SkillVersion) -> None:
    """Publishing is refused for a version built on an outdated base and for
    one numbered below the latest: boards follow the highest published number,
    so the second would be "published" yet run by nobody."""
    if is_behind_latest_published(
        skill, version.base_version
    ) or is_behind_latest_published(skill, version.version):
        raise _stale_base_conflict(skill)


def import_slug_taken(slug: str, source_owner: str) -> ConflictError:
    return ConflictError(
        f"The slug {slug} is taken by another skill; pass a different slug",
        error_code="slug_taken",
        context={"suggested_slug": slugify(f"{slug}-{source_owner}")},
    )


def ensure_import_may_land_on(skill: Skill, origin: str, source_owner: str) -> None:
    if skill.origin != origin:
        raise import_slug_taken(skill.slug, source_owner)
    if skill.archived_at is not None:
        raise ValidationError(
            f"Skill {skill.slug} is archived; unarchive it before importing it again",
            error_code="skill_archived",
        )


def import_source_of(version: SkillVersion) -> dict | None:
    return (version.provenance or {}).get("source")


def newest_imported_version(skill: Skill) -> SkillVersion | None:
    return max(
        (version for version in skill.versions if import_source_of(version)),
        key=lambda version: version.version,
        default=None,
    )


def _credential_kind() -> str:
    """Every interactive login (cookie, IAP, proxy, dev header) reads as one
    kind in the feed: the distinction that matters is a person or a key."""
    from app.core.auth import current_authentication_method

    if current_authentication_method.get() == API_KEY_AUTHENTICATION:
        return API_KEY_AUTHENTICATION
    return "session"


@dataclass(frozen=True)
class AcceptedBundle:
    """A sent bundle that passed the rails, as it will be stored and hashed."""

    entries: list[dict]
    manifest: SkillManifest
    new_blob_payloads: dict[str, bytes]

    @property
    def content_hash(self) -> str:
        return compute_content_hash(self.entries)


def merge_onto_base(
    base_files: list[dict], change: SkillSave
) -> tuple[list[dict], list[SkillFile]]:
    """The bundle a save results in, as (the base version's entries it keeps,
    the sent files replacing or adding by path), with `delete_paths` removed.
    A path sent twice is kept twice, for the bundle rails to refuse."""
    base_by_path = {entry["path"]: entry for entry in base_files}
    sent_paths = {sent.path for sent in change.files}
    for path in change.delete_paths:
        if path not in base_by_path:
            raise ValidationError(
                f"Cannot delete {path}: the base version has no such file"
            )
        if path in sent_paths:
            raise ValidationError(f"File {path} is both sent and deleted")
    replaced_or_deleted = sent_paths | set(change.delete_paths)
    # Kept exactly as stored: a file the save does not name cannot change
    # classification or hash, and its blob is never looked at.
    carried_entries = [
        entry for entry in base_files if entry["path"] not in replaced_or_deleted
    ]
    sent = [
        sent_file(
            file, executable_when_omitted=is_executable(base_by_path.get(file.path, {}))
        )
        for file in change.files
    ]
    return carried_entries, sent


def sent_file(file: SkillSaveFile, *, executable_when_omitted: bool) -> SkillFile:
    return SkillFile(
        **file.model_dump(exclude={"executable"}),
        executable=(
            file.executable if file.executable is not None else executable_when_omitted
        ),
    )


# Characters that make a path lie about itself or break the consumers that
# materialize a bundle onto a filesystem: C0/C7 controls (NUL, newline, tab),
# the BOM, and the bidi overrides/isolates that let "\u202eexe.md" render as
# "dm.exe".
_BIDI_CHARS = frozenset("\ufeff\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069")


def _has_hostile_chars(path: str) -> bool:
    return any(c < " " or c == "\x7f" or c in _BIDI_CHARS for c in path)


def validate_file_path(path: str) -> None:
    if not path:
        raise ValidationError("File path cannot be empty")
    if _has_hostile_chars(path):
        raise ValidationError(
            f"File path contains control or bidi characters: {path!r}"
        )
    if path.startswith("/"):
        raise ValidationError(f"File path must be relative: {path}")
    if "\\" in path:
        raise ValidationError(f"File path must use forward slashes: {path}")
    segments = path.split("/")
    if any(segment in ("", ".", "..") for segment in segments):
        raise ValidationError(f"File path contains unsafe segments: {path}")


def _reject_colliding_paths(paths: list[str]) -> None:
    """Paths a case-insensitive filesystem (macOS, Windows) cannot hold side
    by side: two that differ only by case, or a file where another path needs
    a directory. One would silently overwrite the other on materialization."""
    path_by_folded: dict[str, str] = {}
    for path in paths:
        twin = path_by_folded.setdefault(path.lower(), path)
        if twin != path:
            raise ValidationError(
                f"File paths {twin} and {path} differ only by case"
            )
    for path in paths:
        segments = path.lower().split("/")
        for depth in range(1, len(segments)):
            file_in_the_way = path_by_folded.get("/".join(segments[:depth]))
            if file_in_the_way is not None:
                raise ValidationError(
                    f"File path {file_in_the_way} is also a directory of {path}"
                )


def ensure_caps_before_decoding(
    files: list[SkillFile], carried_file_count: int = 0
) -> None:
    """The caps that can be told from what was sent, before any of it is
    decoded or hashed."""
    if carried_file_count + len(files) > MAX_FILES:
        raise ValidationError(f"A skill bundle is limited to {MAX_FILES} files")
    sent_chars = 0
    for file in files:
        if len(file.content_base64 or "") > MAX_FILE_BASE64_CHARS:
            raise PayloadTooLargeError(
                f"File {file.path} exceeds {MAX_FILE_BYTES} bytes"
            )
        sent_chars += len(file.content or "") + len(file.content_base64 or "")
    if sent_chars > MAX_SENT_CHARS_BEFORE_DECODING:
        raise PayloadTooLargeError(f"Bundle exceeds {MAX_BUNDLE_BYTES} bytes")


def validate_manifest(files: list[dict]) -> SkillManifest:
    """Enforce the bundle rails and return the manifest with its warnings.

    Structure problems are 422s (the frontmatter reject set lives in
    parse_manifest); size problems are 413s (the files' own bytes, per file
    and per bundle).
    """
    if not files:
        raise ValidationError("A skill bundle needs at least a SKILL.md")
    if len(files) > MAX_FILES:
        raise ValidationError(f"A skill bundle is limited to {MAX_FILES} files")

    seen_paths: set[str] = set()
    total_bytes = 0
    for f in files:
        validate_file_path(f["path"])
        if f["path"] in seen_paths:
            raise ValidationError(f"Duplicate file path: {f['path']}")
        seen_paths.add(f["path"])
        size = entry_size(f)
        if size > MAX_FILE_BYTES:
            raise PayloadTooLargeError(
                f"File {f['path']} exceeds {MAX_FILE_BYTES} bytes"
            )
        total_bytes += size
    if total_bytes > MAX_BUNDLE_BYTES:
        raise PayloadTooLargeError(f"Bundle exceeds {MAX_BUNDLE_BYTES} bytes")
    _reject_colliding_paths([f["path"] for f in files])

    manifests = [f for f in files if f["path"] == MANIFEST_PATH]
    if len(manifests) != 1:
        raise ValidationError("A skill bundle needs exactly one root SKILL.md")

    manifest_text = text_content(manifests[0])
    if manifest_text is None:
        raise ValidationError("The root SKILL.md must be UTF-8 text")
    return parse_manifest(manifest_text)


# --- derived at read time -----------------------------------------------------


def stored_manifest(
    version: SkillVersion, skill: Skill | None = None
) -> SkillManifest | None:
    """The manifest of a version already in the registry.

    An older reader accepted it, so one today's reader refuses must not fail
    whoever is reading: it is logged, naming the skill, and reads as None.
    """
    content = next(
        (text_content(f) for f in version.files if f["path"] == MANIFEST_PATH), None
    )
    if content is None:
        return None
    try:
        return parse_manifest(content)
    except (ValidationError, PayloadTooLargeError) as refusal:
        logger.warning(
            "skill_stored_manifest_refused skill=%s version=%s reason=%s",
            skill.slug if skill is not None else version.skill_id,
            version.version,
            refusal.detail,
        )
        return None


def skill_toolsets(version: SkillVersion, skill: Skill | None = None) -> list[str]:
    """The version's declared hand: the ids this taxonomy knows, in order.
    `skill` only names the version in the log when its manifest is refused."""
    declared = version.declared_toolsets
    # NULL: written before the declaration was mirrored beside the bundle.
    if declared is None:
        manifest = stored_manifest(version, skill)
        declared = manifest.declared_toolsets if manifest is not None else []
    return known_toolset_ids(declared)


def version_lint_warnings(
    version: SkillVersion, skill: Skill | None = None
) -> list[str]:
    return lint_prose_against_toolsets(version.files, skill_toolsets(version, skill))


def resolving_version(skill: Skill) -> SkillVersion | None:
    """The version that speaks for the skill in listings and detail: latest
    PUBLISHED, else the newest, else nothing (same order the effective set
    resolves an unpinned binding)."""
    if not skill.versions:
        return None
    if skill.latest_published_version is not None:
        for version in skill.versions:
            if version.version == skill.latest_published_version:
                return version
    return max(skill.versions, key=lambda v: v.version)


def uncovered_toolsets(toolsets: list[str], loop_config: dict | None) -> list[str]:
    """Declared toolsets a board's loop grant cannot cover. The grant is
    `loop_config.tools` (prefixed); empty/absent = the whole surface, so
    nothing is uncovered. A toolset is uncovered when ANY of its tools is
    missing — and an id the taxonomy no longer knows can never be covered."""
    grant = (loop_config or {}).get("tools") or []
    if not grant:
        return []
    granted = {tool.removeprefix(MCP_TOOL_PREFIX) for tool in grant}
    return [
        toolset_id
        for toolset_id in toolsets
        if not (tools_for_known([toolset_id]) or {toolset_id}) <= granted
    ]


def _warn_prose_outside_toolsets(
    slug: str, version: int, files: list[dict], toolsets: list[str]
) -> list[str]:
    warnings = lint_prose_against_toolsets(files, toolsets)
    if warnings:
        logger.warning(
            "skill_prose_outside_toolsets slug=%s version=%s toolsets=%s tools=%s",
            slug,
            version,
            toolsets,
            warnings,
        )
    return warnings


# --- wire builders (the derived fields are not model attributes) -------------


def build_version_read(
    version: SkillVersion, *, lint_warnings: list[str] | None = None
) -> SkillVersionRead:
    """Version metadata. `lint_warnings` stays null unless the caller read
    the version's files to compute it, which a listing never does."""
    return SkillVersionRead(
        id=version.id,
        version=version.version,
        status=version.status,
        content_hash=version.content_hash,
        created_at=version.created_at,
        lint_warnings=lint_warnings,
        created_by_user_id=version.created_by_user_id,
        created_by_agent_id=version.created_by_agent_id,
        approval_id=version.approval_id,
        base_version=version.base_version,
        reason=version.reason,
        provenance=version.provenance,
        source_board_id=version.source_board_id,
        source_card_id=version.source_card_id,
        source_execution_id=version.source_execution_id,
        delegation_id=version.delegation_id,
    )


def build_file_read(entry: dict, blob_payload: bytes | None = None) -> SkillFileRead:
    """`blob_payload`: a binary file's bytes, when the read is to carry them."""
    return SkillFileRead(
        path=entry["path"],
        content=text_content(entry),
        content_base64=(
            base64.b64encode(blob_payload).decode("ascii")
            if blob_payload is not None
            else None
        ),
        sha256=entry_sha256(entry),
        size=entry_size(entry),
        binary=is_binary(entry),
        executable=is_executable(entry),
    )


def build_linted_version_read(version: SkillVersion) -> SkillVersionRead:
    return build_version_read(version, lint_warnings=version_lint_warnings(version))


def build_version_detail_read(
    version: SkillVersion, blob_payloads: dict[str, bytes]
) -> SkillVersionDetailRead:
    toolsets = skill_toolsets(version)
    linted = build_version_read(
        version, lint_warnings=lint_prose_against_toolsets(version.files, toolsets)
    )
    return SkillVersionDetailRead(
        **linted.model_dump(),
        files=[
            build_file_read(entry, blob_payloads.get(blob_digest(entry)))
            for entry in version.files
        ],
        toolsets=toolsets,
    )


def _skill_columns(skill: Skill) -> dict:
    return {
        "id": skill.id,
        "slug": skill.slug,
        "name": skill.name,
        "description": skill.description,
        "latest_published_version": skill.latest_published_version,
        "origin": skill.origin,
        "archived_at": skill.archived_at,
        "updated_at": skill.updated_at,
    }


def wire_version_status(stored_status: str | None) -> str | None:
    if stored_status == SkillVersionStatus.proposed.value:
        return "pending_review"
    return stored_status


def build_skill_list_item(
    skill: Skill,
    version: SkillVersion | None,
    newest_version_status: str | None,
    has_proposed_version: bool,
) -> SkillListItem:
    return SkillListItem(
        **_skill_columns(skill),
        toolsets=skill_toolsets(version, skill) if version else [],
        latest_version_status=wire_version_status(newest_version_status),
        has_pending_proposal=has_proposed_version,
    )


def build_imported_source_read(skill: Skill) -> ImportedSkillSourceRead | None:
    imported = newest_imported_version(skill)
    if imported is None:
        return None
    return ImportedSkillSourceRead(
        **{
            field: import_source_of(imported)[field]
            for field in ImportedSkillSourceRead.model_fields
            if field != "version"
        },
        version=imported.version,
    )


def build_skill_read(skill: Skill) -> SkillRead:
    """Only the resolving version has its files loaded (get_skill_detail):
    it alone decides the skill's `toolsets` and `lint_warnings`."""
    version = resolving_version(skill)
    toolsets = skill_toolsets(version, skill) if version else []
    return SkillRead(
        **_skill_columns(skill),
        created_at=skill.created_at,
        versions=[
            build_version_read(v)
            for v in sorted(skill.versions, key=lambda v: v.version)
        ],
        toolsets=toolsets,
        lint_warnings=(
            lint_prose_against_toolsets(version.files, toolsets) if version else []
        ),
        source=build_imported_source_read(skill),
        upstream_check=skill.upstream_check,
    )


class SkillService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.repo = SkillRepository(db)
        self.versions = SkillVersionRepository(db)
        self.bindings = BoardSkillRepository(db)
        self.blobs = SkillBlobRepository(db)
        self.activity = ActivityService(db)
        self.audit = SkillAuditEventRepository(db)

    # --- workspace registry --------------------------------------------------

    async def list_skills(
        self, workspace_id: uuid.UUID, include_archived: bool = False
    ) -> list[SkillListItem]:
        rows = await self.repo.list_with_resolving_version(
            workspace_id, include_archived=include_archived
        )
        await self.versions.load_files(
            [
                version
                for _, version, *_ in rows
                if version is not None and version.declared_toolsets is None
            ]
        )
        return [build_skill_list_item(*row) for row in rows]

    async def get_skill_detail(self, workspace_id: uuid.UUID, slug: str) -> Skill:
        skill = await self._find_skill_detail(workspace_id, slug)
        if skill is None:
            raise ResourceNotFoundError("Skill not found")
        return skill

    async def _find_skill_detail(
        self, workspace_id: uuid.UUID, slug: str
    ) -> Skill | None:
        """The skill with every version's metadata, and the file bodies of
        the resolving version only."""
        skill = await self.repo.get_detail_by_slug(workspace_id, slug)
        if skill is not None and (version := resolving_version(skill)) is not None:
            await self.versions.load_files([version])
        return skill

    async def get_or_create_skill(
        self,
        workspace_id: uuid.UUID,
        data: SkillCreate,
        user_id: uuid.UUID,
        source_board_id: uuid.UUID | None = None,
    ) -> tuple[Skill, bool, list[str]]:
        """Idempotent create-by-slug: an existing slug returns the existing
        skill untouched — agents retry, and a retry must not stack versions.
        Returns (skill, created, the bundle's warnings)."""
        existing = await self._find_skill_detail(workspace_id, data.slug)
        if existing is not None:
            return existing, False, []

        if data.base_version is not None:
            raise ValidationError("A new skill cannot name an existing base version")
        bundle = await self._accept_bundle(workspace_id, data.files)
        try:
            skill = await self._create_skill_with_draft(
                workspace_id, data.slug, bundle, user_id, data.reason, source_board_id
            )
        except _SkillSlugTaken:
            return await self.get_skill_detail(workspace_id, data.slug), False, []
        return skill, True, bundle.manifest.warnings

    async def _create_skill_with_draft(
        self,
        workspace_id: uuid.UUID,
        slug: str,
        bundle: AcceptedBundle,
        user_id: uuid.UUID,
        reason: str | None,
        source_board_id: uuid.UUID | None,
    ) -> Skill:
        manifest = bundle.manifest
        skill = await self._insert_skill(
            workspace_id=workspace_id,
            slug=slug,
            name=manifest.name,
            description=manifest.description,
            created_by=user_id,
        )
        version = await self._create_next_version(
            skill,
            **await self._stored_bundle_columns(workspace_id, bundle),
            status=SkillVersionStatus.draft.value,
            created_by_user_id=user_id,
            reason=reason,
            provenance=await self._actor_snapshot(user_id),
            source_board_id=source_board_id,
        )
        _warn_prose_outside_toolsets(
            slug, version.version, bundle.entries, manifest.toolsets
        )
        await self._record_event(
            skill, "authored", user_id, version=version, reason=reason
        )
        await self.activity.record(
            workspace_id=workspace_id,
            actor_id=user_id,
            entity_type=ActivityEntityType.skill,
            entity_id=skill.id,
            # No message_key: v1 skill events render the summary fallback (the
            # localization pass rides with the W2 proposals slice).
            message_key=None,
            message_params=None,
            action=ActivityAction.created,
            summary=f"skill {skill.slug} created",
        )
        return await self.get_skill_detail(workspace_id, slug)

    async def archive_skill(
        self, workspace_id: uuid.UUID, slug: str, user_id: uuid.UUID
    ) -> Skill:
        """Idempotent soft-archive: re-archiving preserves the original
        `archived_at`/`archived_by` untouched."""
        # Locked so a discard cannot remove the last version of a skill that
        # is being archived: an archived skill always has something in it.
        skill = await self._lock_skill(workspace_id, slug)
        if skill.archived_at is None:
            await self.repo.update(
                skill,
                archived_at=datetime.now(timezone.utc),
                archived_by=user_id,
            )
            await self._record_event(skill, "archived", user_id)
            await self.activity.record(
                workspace_id=workspace_id,
                actor_id=user_id,
                entity_type=ActivityEntityType.skill,
                entity_id=skill.id,
                # No message_key: v1 skill events render the summary fallback.
                message_key=None,
                message_params=None,
                action=ActivityAction.archived,
                summary=f"skill {skill.slug} archived",
            )
        return await self.get_skill_detail(workspace_id, slug)

    async def unarchive_skill(
        self, workspace_id: uuid.UUID, slug: str, user_id: uuid.UUID
    ) -> Skill:
        skill = await self._get_skill(workspace_id, slug)
        if skill.archived_at is not None:
            await self.repo.update(skill, archived_at=None, archived_by=None)
            await self._record_event(skill, "unarchived", user_id)
            await self.activity.record(
                workspace_id=workspace_id,
                actor_id=user_id,
                entity_type=ActivityEntityType.skill,
                entity_id=skill.id,
                # No message_key: v1 skill events render the summary fallback.
                message_key=None,
                message_params=None,
                action=ActivityAction.unarchived,
                summary=f"skill {skill.slug} unarchived",
            )
            # Archived with no version, which only a skill from before the
            # discard can be: unarchived, it is emptied like any other.
            if await self.repo.is_emptied(skill.id):
                await self._forget_emptied_skill(skill)
                return await self.repo.get_detail_by_id(skill.id)
        return await self.get_skill_detail(workspace_id, slug)

    # --- versions ------------------------------------------------------------

    async def get_version(
        self, workspace_id: uuid.UUID, slug: str, version: int
    ) -> SkillVersion:
        _, row = await self.get_version_with_skill(workspace_id, slug, version)
        return row

    async def get_version_with_skill(
        self, workspace_id: uuid.UUID, slug: str, version: int
    ) -> tuple[Skill, SkillVersion]:
        """The skill is looked up once: a second lookup could find it emptied
        by a discard committed in between."""
        skill = await self._get_skill(workspace_id, slug)
        row = await self.versions.get_by_number(skill.id, version)
        if row is None:
            raise ResourceNotFoundError("Skill version not found")
        return skill, row

    async def get_version_detail(
        self,
        workspace_id: uuid.UUID,
        slug: str,
        version: int,
        binary_files_as: BinaryFilesAs | None,
    ) -> SkillVersionDetailRead:
        row = await self.get_version(workspace_id, slug, version)
        digests = blob_digests(row.files)
        # A runner or MCP client from before binary files does not ask how it
        # wants them. Given this version it would write the text files, leave
        # the binary ones out and report the skill installed, so it is told
        # to update instead.
        if digests and binary_files_as is None:
            raise ConflictError(
                f"Version {version} of skill {slug} has binary files, which "
                "this runner or MCP client is too old to read. Update the "
                "runner or MCP client and try again.",
                error_code=BINARY_FILES_NEED_NEWER_CLIENT_ERROR_CODE,
            )
        blob_payloads = (
            await self._blob_payloads(workspace_id, digests)
            if binary_files_as == "base64"
            else {}
        )
        return build_version_detail_read(row, blob_payloads)

    async def get_file_bytes(
        self, workspace_id: uuid.UUID, slug: str, version: int, path: str
    ) -> bytes:
        row = await self.get_version(workspace_id, slug, version)
        entry = next((f for f in row.files if f["path"] == path), None)
        if entry is None:
            raise ResourceNotFoundError("Skill file not found")
        digest = blob_digest(entry)
        if digest is None:
            return entry["content"].encode("utf-8")
        return (await self._blob_payloads(workspace_id, {digest}))[digest]

    async def create_version(
        self,
        workspace_id: uuid.UUID,
        slug: str,
        files: list[SkillFile],
        user_id: uuid.UUID,
        reason: str | None = None,
        base_version: int | None = None,
        source_board_id: uuid.UUID | None = None,
    ) -> tuple[SkillVersion, list[str]]:
        """Returns (the drafted version, the bundle's warnings)."""
        skill = await self._lock_skill(workspace_id, slug)
        await self._validate_base_version(skill, base_version)
        bundle = await self._accept_bundle(workspace_id, files)
        return await self._draft_version(
            skill, bundle, user_id, reason, base_version, source_board_id
        )

    async def _draft_version(
        self,
        skill: Skill,
        bundle: AcceptedBundle,
        user_id: uuid.UUID,
        reason: str | None,
        base_version: int | None,
        source_board_id: uuid.UUID | None,
    ) -> tuple[SkillVersion, list[str]]:
        workspace_id, slug = skill.workspace_id, skill.slug
        manifest = bundle.manifest
        row = await self._create_next_version(
            skill,
            **await self._stored_bundle_columns(workspace_id, bundle),
            status=SkillVersionStatus.draft.value,
            created_by_user_id=user_id,
            base_version=base_version,
            reason=reason,
            provenance=await self._actor_snapshot(user_id),
            source_board_id=source_board_id,
        )
        _warn_prose_outside_toolsets(
            slug, row.version, bundle.entries, manifest.toolsets
        )
        await self._record_event(skill, "authored", user_id, version=row, reason=reason)
        await self.activity.record(
            workspace_id=workspace_id,
            actor_id=user_id,
            entity_type=ActivityEntityType.skill,
            entity_id=skill.id,
            # No message_key: v1 skill events render the summary fallback (the
            # localization pass rides with the W2 proposals slice).
            message_key=None,
            message_params=None,
            action=ActivityAction.updated,
            summary=f"skill {skill.slug} version {row.version} drafted",
        )
        return row, manifest.warnings

    async def publish_version(
        self,
        workspace_id: uuid.UUID,
        slug: str,
        version: int,
        user_id: uuid.UUID,
        *,
        approval_id: uuid.UUID | None = None,
        reason: str | None = None,
    ) -> SkillVersion:
        skill = await self._lock_skill(workspace_id, slug)
        row = await self.versions.get_by_number(skill.id, version)
        if row is None:
            raise ResourceNotFoundError("Skill version not found")
        if row.status == SkillVersionStatus.published.value:
            return row
        if row.status == SkillVersionStatus.rejected.value:
            raise ConflictError("A rejected skill version cannot be published")

        ensure_publication_is_current(skill, row)
        return await self._publish(
            skill,
            row,
            user_id,
            replaced=await self._latest_published(skill),
            reason=reason,
            approval_id=approval_id,
        )

    async def discard_draft(
        self,
        workspace_id: uuid.UUID,
        slug: str,
        version: int,
        user_id: uuid.UUID,
        role: WorkspaceRole,
    ) -> None:
        """Remove an unpublished draft. Open to whoever may write skills here
        and to the draft's own author, who may have imported it without that
        right. Idempotent for them: a version that is not there is left that
        way, also on a skill this already emptied.

        The skill row always stays and the number is never issued again. A
        skill left with no version is emptied: it reads as gone and its slug
        is free. An archived skill keeps its last version: it was put away on
        purpose, and unarchiving it must bring something back.
        """
        skill = await self._lock_row_at_slug(workspace_id, slug)
        draft = await self.versions.get_by_number(skill.id, version)
        if draft is None:
            # Anyone who could not have discarded it gets the answer of a slug
            # never used: a 204 would tell them what the slug once held.
            if await role_may_write_skills(
                self.db, workspace_id, role
            ) or await self.versions.has_draft_by(skill.id, user_id):
                return
            raise ResourceNotFoundError("Skill not found")
        if draft.created_by_user_id != user_id and not await role_may_write_skills(
            self.db, workspace_id, role
        ):
            raise ForbiddenError(NO_SKILL_RIGHTS_MESSAGE)
        is_draft = draft.status == SkillVersionStatus.draft.value
        if (
            is_draft
            and skill.archived_at is not None
            and await self.versions.count_for_skill(skill.id) == 1
        ):
            raise ConflictError(
                f"Version {version} is the last version of archived skill "
                f"{slug}; unarchive the skill before discarding it",
                error_code=ARCHIVED_DRAFT_KEPT_ERROR_CODE,
            )
        if not is_draft or not await self.versions.discard_draft(draft):
            raise ConflictError(
                f"Version {version} of skill {slug} is {draft.status}; only a "
                "draft can be discarded",
                error_code=VERSION_NOT_DRAFT_ERROR_CODE,
            )
        if skill.version_high_water < version:
            # Issued by the previous release during a rolling deploy, which
            # does not raise the mark: once gone, only the mark remembers it.
            await self.repo.update(skill, version_high_water=version)
        await self._record_event(skill, "discarded", user_id, version=draft)
        await self.activity.record(
            workspace_id=workspace_id,
            actor_id=user_id,
            entity_type=ActivityEntityType.skill,
            entity_id=skill.id,
            message_key="activity.skill.draft_discarded",
            message_params={
                "skill_slug": skill.slug,
                "skill_name": skill.name,
                "skill_version": version,
                "credential_kind": _credential_kind(),
            },
            action=ActivityAction.updated,
            summary=f"skill {slug} version {version} discarded",
        )
        if await self.repo.is_emptied(skill.id):
            await self._forget_emptied_skill(skill)

    async def _forget_emptied_skill(self, skill: Skill) -> None:
        """Nothing may still lead to a skill that reads as gone: no board
        runs it and no import finds it by its origin."""
        await self.bindings.delete_for_skill(skill.id)
        await self.repo.update(skill, origin=None)

    async def restore_version(
        self,
        workspace_id: uuid.UUID,
        slug: str,
        version: int,
        user_id: uuid.UUID,
        *,
        reason: str | None = None,
    ) -> tuple[SkillVersion, bool]:
        """Publish an earlier published version's bytes as a new version.
        Returns (the latest published version, whether a restore was written).
        """
        skill = await self._lock_skill(workspace_id, slug)
        if skill.archived_at is not None:
            raise ValidationError(
                f"Skill {slug} is archived; unarchive it before restoring a version"
            )
        target = await self.versions.get_by_number(skill.id, version)
        if target is None:
            raise ResourceNotFoundError("Skill version not found")
        if target.status != SkillVersionStatus.published.value:
            raise ValidationError(
                f"Only a published version can be restored; version {version} "
                f"is {target.status}"
            )
        replaced = await self._latest_published(skill)
        # The only no-op is bytes boards already run. An OLDER version with
        # the same hash must not make this one: content-hash idempotency would
        # then swallow the undo of whatever was published in between.
        if replaced is not None and target.content_hash == replaced.content_hash:
            return replaced, False

        manifest = stored_manifest(target, skill)
        row = await self._create_next_version(
            skill,
            files=target.files,
            declared_toolsets=(
                manifest.declared_toolsets
                if manifest is not None
                else target.declared_toolsets
            ),
            status=SkillVersionStatus.draft.value,
            created_by_user_id=user_id,
            content_hash=target.content_hash,
            base_version=replaced.version if replaced else None,
            reason=reason,
            provenance={
                **await self._actor_snapshot(user_id),
                "restored_from_version": target.version,
            },
        )
        await self._record_event(
            skill,
            "restored",
            user_id,
            version=row,
            reason=reason,
            details={"restored_from_version": target.version},
        )
        restored = await self._publish(
            skill,
            row,
            user_id,
            replaced=replaced,
            reason=reason,
            restored_from_version=target.version,
        )
        return restored, True

    async def _publish(
        self,
        skill: Skill,
        row: SkillVersion,
        user_id: uuid.UUID,
        *,
        replaced: SkillVersion | None,
        reason: str | None,
        approval_id: uuid.UUID | None = None,
        restored_from_version: int | None = None,
    ) -> SkillVersion:
        """Where every publication lands, whichever path decided it: a direct
        publish, an approved proposal or a restore. `replaced` is the latest
        published version this one takes over from, if there is one."""
        # Warn on publish, never reject: the operator chose this version.
        _warn_prose_outside_toolsets(
            skill.slug, row.version, row.files, skill_toolsets(row, skill)
        )
        replaced_version = replaced.version if replaced else None
        # The skill reads as its published version does: this is the one place
        # its name and description change. A manifest today's reader refuses
        # keeps the current ones.
        manifest = stored_manifest(row, skill)
        identity = (
            {"name": manifest.name, "description": manifest.description}
            if manifest is not None
            else {}
        )
        row = await self.versions.update(row, status=SkillVersionStatus.published.value)
        # Never down from a version that exists; a pointer at nothing (null or
        # dangling) is simply replaced.
        await self.repo.update(
            skill,
            latest_published_version=max(replaced_version or 0, row.version),
            **identity,
        )
        # Refreshing the parent can expire an eagerly loaded version collection.
        await self.db.refresh(row)
        await self._record_event(
            skill,
            "published",
            user_id,
            version=row,
            reason=reason,
            details={"approval_id": str(approval_id) if approval_id else None},
        )
        await self._record_publication_activity(
            skill,
            row,
            user_id,
            reason=reason,
            replaced_version=replaced_version,
            restored_from_version=restored_from_version,
        )
        return row

    async def _record_publication_activity(
        self,
        skill: Skill,
        row: SkillVersion,
        user_id: uuid.UUID,
        *,
        reason: str | None,
        replaced_version: int | None,
        restored_from_version: int | None,
    ) -> None:
        subject = {
            "workspace_id": skill.workspace_id,
            "actor_id": user_id,
            "entity_type": ActivityEntityType.skill,
            "entity_id": skill.id,
            # A restore is a publication too: its own action would need an
            # enum migration, so the message key tells the two apart.
            "action": ActivityAction.published,
        }
        credential_kind = _credential_kind()
        diff_from_version = replaced_version or NO_REPLACED_VERSION
        # Two literal calls on purpose: the call-site contract guard reads
        # each key's parameter names from the source.
        if restored_from_version is None:
            await self.activity.record(
                **subject,
                message_key="activity.skill.published",
                message_params={
                    "skill_slug": skill.slug,
                    "skill_name": skill.name,
                    "skill_version": row.version,
                    "credential_kind": credential_kind,
                    "change_reason": reason,
                    "diff_from_version": diff_from_version,
                    "diff_to_version": row.version,
                },
                summary=f"skill {skill.slug} version {row.version} published",
            )
        else:
            await self.activity.record(
                **subject,
                message_key="activity.skill.restored",
                message_params={
                    "skill_slug": skill.slug,
                    "skill_name": skill.name,
                    "skill_version": row.version,
                    "restored_from_version": restored_from_version,
                    "credential_kind": credential_kind,
                    "change_reason": reason,
                    "diff_from_version": diff_from_version,
                    "diff_to_version": row.version,
                },
                summary=(
                    f"skill {skill.slug} version {row.version} restored from "
                    f"version {restored_from_version}"
                ),
            )

    # --- proposals (W2, card cdcf94b7) ---------------------------------------

    async def propose_skill(
        self, workspace_id: uuid.UUID, data: SkillProposalCreate, user_id: uuid.UUID
    ) -> tuple[dict, bool]:
        """Agent proposal path: a new 'proposed' version plus its pending
        ApprovalRequest — a human decides, and the approval hook publishes.

        Idempotent on (slug, content_hash) while the earlier proposal is still
        pending: agents retry, and a retry must not stack versions or
        approvals. Returns (wire payload, created).
        """
        # Lazy import as in kanban/board.py: core.auth and the service layer
        # load each other lazily.
        from app.core.auth import current_agent_id

        agent_id = current_agent_id.get()
        if agent_id is None:
            raise ForbiddenError(
                "Proposals are for runners. In your own agent session use "
                "save_skill, which publishes for people with skill rights. It "
                f"needs backplane-mcp {SAVE_SKILL_MIN_MCP_VERSION} or newer.",
                error_code=USE_SAVE_SKILL_ERROR_CODE,
                context={
                    "tool": "save_skill",
                    "min_mcp_version": SAVE_SKILL_MIN_MCP_VERSION,
                },
            )

        if data.board_id is not None:
            await self._ensure_board_allows_proposals(workspace_id, data.board_id)

        bundle = await self._accept_bundle(workspace_id, data.files)
        return await self._propose_bundle(
            workspace_id,
            data.slug,
            bundle,
            user_id,
            agent_id,
            reason=data.reason,
            base_version=data.base_version,
            board_id=data.board_id,
        )

    async def _propose_bundle(
        self,
        workspace_id: uuid.UUID,
        slug: str,
        bundle: AcceptedBundle,
        user_id: uuid.UUID,
        agent_id: uuid.UUID,
        *,
        reason: str | None,
        base_version: int | None,
        board_id: uuid.UUID | None,
    ) -> tuple[dict, bool]:
        manifest = bundle.manifest
        name, description = manifest.name, manifest.description
        content_hash = bundle.content_hash

        skill = await self._lock_skill_if_in_use(workspace_id, slug)
        if skill is not None:
            if skill.archived_at is not None:
                raise ValidationError(
                    f"Skill {slug} is archived — proposals cannot target "
                    "an archived skill"
                )
            # Before the idempotency lookup: a retry on a base that has since
            # fallen behind is a stale edit, not a proposal already made.
            await self._validate_base_version(skill, base_version)
            pending = await self._find_pending_proposal(skill, content_hash)
            if pending is not None:
                return {**pending, "warnings": manifest.warnings}, False
        else:
            if base_version is not None:
                raise ValidationError(
                    "A new skill cannot name an existing base version"
                )
            try:
                skill = await self._insert_skill(
                    workspace_id=workspace_id,
                    slug=slug,
                    name=name,
                    description=description,
                    created_by=user_id,
                    origin=f"proposal:agent:{agent_id}",
                )
            except _SkillSlugTaken:
                raise _created_while_saving_conflict(slug) from None

        row = await self._create_next_version(
            skill,
            **await self._stored_bundle_columns(workspace_id, bundle),
            status=SkillVersionStatus.proposed.value,
            created_by_agent_id=agent_id,
            created_by_user_id=user_id,
            base_version=base_version,
            reason=reason,
            provenance=await self._actor_snapshot(user_id),
            source_board_id=board_id,
        )
        _warn_prose_outside_toolsets(
            skill.slug, row.version, bundle.entries, manifest.toolsets
        )
        # Through the approvals service so risk scoring runs — and the
        # skill_publication base score guarantees it lands pending, never
        # auto-approved.
        approval = await ApprovalService(self.db).create_approval(
            workspace_id,
            ApprovalCreate(
                agent_id=agent_id,
                board_id=board_id,
                category=ApprovalCategory.skill_publication,
                action_description=(
                    f"Publish skill {skill.slug} version {row.version}"
                ),
                action_payload={
                    "skill_id": str(skill.id),
                    "version": row.version,
                    "slug": skill.slug,
                },
            ),
        )
        await self.versions.update(row, approval_id=approval.id)
        await self._record_event(
            skill,
            "authored",
            user_id,
            version=row,
            reason=reason,
            details={
                "approval_id": str(approval.id),
                "source_board_id": str(board_id) if board_id else None,
            },
        )
        return {
            "approval_id": approval.id,
            "skill_slug": skill.slug,
            "version": row.version,
            "status": SkillVersionStatus.proposed.value,
            "warnings": manifest.warnings,
        }, True

    async def _find_pending_proposal(
        self, skill: Skill, content_hash: str
    ) -> dict | None:
        # The approval's status is authoritative; the version's is the index —
        # a decided approval means no pending proposal even if the row still
        # reads 'proposed'.
        row = await self.versions.get_proposed_by_hash(skill.id, content_hash)
        if row is None or row.approval_id is None:
            return None
        # Approving it would be refused as stale, so the same bytes rebased on
        # the current version are a new proposal, not this one again.
        if is_behind_latest_published(skill, row.base_version):
            return None
        approval = await ApprovalRepository(self.db).get_by_id(row.approval_id)
        if approval is None or approval.status != ApprovalStatus.pending:
            return None
        return {
            "approval_id": approval.id,
            "skill_slug": skill.slug,
            "version": row.version,
            "status": SkillVersionStatus.proposed.value,
        }

    async def _ensure_board_allows_proposals(
        self, workspace_id: uuid.UUID, board_id: uuid.UUID
    ) -> None:
        """The per-board loop-config gate, checked BEFORE any write so a
        gated proposal leaves nothing behind. A missing key defaults open —
        only an explicit False closes the board."""
        board = await self._get_workspace_board(workspace_id, board_id)
        config = board.loop_config or {}
        if not config.get(
            "skills_proposal_enabled",
            LOOP_CONFIG_DEFAULTS["skills_proposal_enabled"],
        ):
            raise ForbiddenError("Skill proposals are disabled for this board")

    async def _get_workspace_board(
        self, workspace_id: uuid.UUID, board_id: uuid.UUID
    ) -> Board:
        board = await BoardRepository(self.db).get_by_id(board_id)
        if board is None or board.workspace_id != workspace_id:
            raise ResourceNotFoundError("Board not found")
        return board

    # --- save: one call, published or pending by who asks --------------------

    async def save_skill(
        self,
        workspace_id: uuid.UUID,
        slug: str,
        data: SkillSave,
        user_id: uuid.UUID,
        role: WorkspaceRole,
    ) -> tuple[SkillSaveRead, bool]:
        """An agent-linked key proposes; anyone else who may write skills
        here authors and publishes in this one request. Returns (the outcome,
        whether anything was written)."""
        from app.core.auth import current_agent_id

        agent_id = current_agent_id.get()
        saved_by_agent = agent_id is not None
        if saved_by_agent:
            # A key cannot do what its owner cannot: a viewer requests nothing.
            if role == WorkspaceRole.viewer:
                raise ForbiddenError(NO_SKILL_RIGHTS_MESSAGE)
            # The proposals route lets the board be omitted, which skips its
            # `skills_proposal_enabled` switch. A save never does.
            if data.board_id is None:
                raise ValidationError(
                    "board_id is required when an agent saves a skill: pass "
                    "the board this work belongs to"
                )
            # Before the unchanged and stale answers: a closed board is told
            # nothing about the skill.
            await self._ensure_board_allows_proposals(workspace_id, data.board_id)
        else:
            if not await role_may_write_skills(self.db, workspace_id, role):
                raise ForbiddenError(NO_SKILL_RIGHTS_MESSAGE)
            if data.board_id is not None:
                await self._get_workspace_board(workspace_id, data.board_id)
        if not data.files and not data.delete_paths:
            raise ValidationError(
                "Nothing to save: send the files to add or replace, or delete_paths"
            )

        skill = await self._lock_skill_if_in_use(workspace_id, slug)
        if skill is not None and skill.archived_at is not None:
            raise ValidationError(
                f"Skill {slug} is archived; unarchive it before saving to it"
            )
        latest = await self._latest_published(skill) if skill is not None else None
        base = await self._patch_base(slug, skill, latest, data)
        base_refusal = _base_refusal(skill, latest, data.base_version)
        try:
            carried_entries, files = merge_onto_base(
                base.files if base is not None else [], data
            )
            bundle = await self._accept_bundle(workspace_id, files, carried_entries)
        except ValidationError:
            # A change that cannot be told apart from the live bundle is
            # answered about its base, as it was before the bundle was read.
            if base_refusal is not None:
                raise base_refusal from None
            raise
        manifest = bundle.manifest
        # Only bytes boards already run are a no-op, as for a restore. Checked
        # before the base refusals: a retry of a save that already landed
        # names a base it has itself replaced, or none at all.
        if latest is not None and bundle.content_hash == latest.content_hash:
            return (
                SkillSaveRead(
                    status="unchanged",
                    skill_slug=slug,
                    version=latest.version,
                    approval_id=None,
                    warnings=manifest.warnings,
                ),
                False,
            )
        if base_refusal is not None:
            raise base_refusal

        if saved_by_agent:
            proposal, proposed = await self._propose_bundle(
                workspace_id,
                slug,
                bundle,
                user_id,
                agent_id,
                reason=data.reason,
                base_version=data.base_version,
                board_id=data.board_id,
            )
            return (
                SkillSaveRead(
                    status="pending_review",
                    skill_slug=slug,
                    version=proposal["version"],
                    approval_id=proposal["approval_id"],
                    warnings=proposal["warnings"],
                ),
                proposed,
            )

        if skill is None:
            if await self._find_skill_detail(workspace_id, slug) is not None:
                # Its versions are another caller's: publishing one here would
                # publish what this request never sent.
                raise _created_while_saving_conflict(slug)
            try:
                created = await self._create_skill_with_draft(
                    workspace_id, slug, bundle, user_id, data.reason, data.board_id
                )
            except _SkillSlugTaken:
                raise _created_while_saving_conflict(slug) from None
            drafted_version = created.versions[0].version
        else:
            await self._validate_base_version(skill, data.base_version)
            drafted, _ = await self._draft_version(
                skill, bundle, user_id, data.reason, data.base_version, data.board_id
            )
            drafted_version = drafted.version
        published = await self.publish_version(
            workspace_id, slug, drafted_version, user_id, reason=data.reason
        )
        return (
            SkillSaveRead(
                status="published",
                skill_slug=slug,
                version=published.version,
                approval_id=None,
                warnings=manifest.warnings,
            ),
            True,
        )

    async def _patch_base(
        self,
        slug: str,
        skill: Skill | None,
        latest: SkillVersion | None,
        data: SkillSave,
    ) -> SkillVersion | None:
        """The version the sent files are a change set on. None when they are
        the whole bundle: nothing is published yet, or no base was named."""
        if skill is None or latest is None:
            if data.base_version is not None or data.delete_paths:
                raise ValidationError(
                    f"Skill {slug} has no published version to build on: send "
                    "the whole bundle, without base_version or delete_paths"
                )
            return None
        if data.base_version is None:
            return None
        base = await self.versions.get_by_number(skill.id, data.base_version)
        if base is None:
            raise ValidationError("Base skill version not found")
        if base.version > latest.version:
            raise ValidationError(
                f"Version {base.version} of skill {slug} is not published: "
                "save on the latest published version, which is "
                f"{latest.version}"
            )
        return base

    # --- board bindings ------------------------------------------------------

    async def get_board_effective_skills(
        self, board_id: uuid.UUID
    ) -> list[EffectiveSkillRead]:
        rows = await self.bindings.list_effective_for_board(board_id)
        loop_config = await self._board_loop_config(board_id)
        items = []
        for skill, binding, version in rows:
            toolsets = skill_toolsets(version, skill)
            items.append(
                EffectiveSkillRead(
                    skill_id=skill.id,
                    slug=skill.slug,
                    name=skill.name,
                    description=skill.description,
                    version=version.version,
                    content_hash=version.content_hash,
                    enabled=binding.enabled,
                    pinned_version=binding.pinned_version,
                    role=binding.role,
                    toolsets=toolsets,
                    uncovered_toolsets=uncovered_toolsets(toolsets, loop_config),
                )
            )
        return items

    async def list_board_bindings(
        self, board_id: uuid.UUID
    ) -> list[BoardSkillBindingRow]:
        rows = await self.bindings.list_for_board(board_id)
        loop_config = await self._board_loop_config(board_id)
        items = []
        for skill, binding, resolved in rows:
            # A binding that resolves to nothing has no manifest to read;
            # a DISABLED one still resolves, so the operator sees the drift
            # before re-enabling.
            toolsets = (
                skill_toolsets(resolved, skill) if resolved is not None else []
            )
            items.append(
                BoardSkillBindingRow(
                    skill_id=skill.id,
                    slug=skill.slug,
                    name=skill.name,
                    enabled=binding.enabled,
                    pinned_version=binding.pinned_version,
                    role=binding.role,
                    resolved_version=resolved.version if resolved is not None else None,
                    toolsets=toolsets,
                    uncovered_toolsets=uncovered_toolsets(toolsets, loop_config),
                )
            )
        return items

    async def _board_loop_config(self, board_id: uuid.UUID) -> dict | None:
        """Coverage is judged against the LOOP grant: the pipeline path grants
        per stage, not per board, so only loop-mode boards can drift."""
        board = await BoardRepository(self.db).get_by_id(board_id)
        return board.loop_config if board is not None else None

    async def set_binding(
        self,
        workspace_id: uuid.UUID,
        board_id: uuid.UUID,
        slug: str,
        payload: BoardSkillBindingPut,
        user_id: uuid.UUID,
    ) -> BoardSkill:
        # Locked like every other writer: behind a discard that empties the
        # skill, a bind finds it gone instead of binding what reads as gone.
        skill = await self._lock_skill(workspace_id, slug)
        binding = await self.bindings.get_binding(board_id, skill.id)
        # Archive closes NEW attachment points only — an existing binding
        # stays adjustable (toggle, pin, unbind) after the archive.
        if binding is None and skill.archived_at is not None:
            raise ValidationError(f"Skill {slug} is archived and cannot be bound")
        pin_provided = "pinned_version" in payload.model_fields_set
        # `enabled` is tri-state like the pin: absence means "no change", so a
        # pin-only PUT cannot silently re-enable a deliberately disabled skill.
        enabled_provided = "enabled" in payload.model_fields_set
        if payload.pinned_version is not None:
            pinned = await self.versions.get_by_number(skill.id, payload.pinned_version)
            if pinned is None:
                raise ValidationError(
                    f"Skill {slug} has no version {payload.pinned_version}"
                )
            # Only the REQUESTED pin is checked: a stale non-published pin
            # already stored must not block the toggle or unpin that fixes it.
            if pinned.status != SkillVersionStatus.published.value:
                raise ValidationError(
                    f"Skill {slug} version {payload.pinned_version} is "
                    f"{pinned.status}; only a published version can be pinned"
                )

        if binding is None:
            binding = await self.bindings.create(
                board_id=board_id,
                skill_id=skill.id,
                enabled=payload.enabled,
                pinned_version=payload.pinned_version,
                bound_by=user_id,
            )
            await self.db.refresh(binding)
        else:
            updates: dict = {"bound_by": user_id}
            if enabled_provided:
                updates["enabled"] = payload.enabled
            if pin_provided:
                updates["pinned_version"] = payload.pinned_version
            binding = await self.bindings.update(binding, **updates)
        await self.activity.record(
            workspace_id=workspace_id,
            actor_id=user_id,
            entity_type=ActivityEntityType.board,
            entity_id=board_id,
            message_key=None,
            message_params=None,
            action=ActivityAction.updated,
            board_id=board_id,
            summary=f"skill {skill.slug} bound",
        )
        return binding

    async def remove_binding(
        self,
        workspace_id: uuid.UUID,
        board_id: uuid.UUID,
        slug: str,
        user_id: uuid.UUID,
    ) -> None:
        # Emptied or not: a binding left on an emptied skill can still go.
        skill = await self._lock_row_at_slug(workspace_id, slug)
        binding = await self.bindings.get_binding(board_id, skill.id)
        if binding is None:
            return
        await self.bindings.delete(binding)
        await self.activity.record(
            workspace_id=workspace_id,
            actor_id=user_id,
            entity_type=ActivityEntityType.board,
            entity_id=board_id,
            message_key=None,
            message_params=None,
            action=ActivityAction.updated,
            board_id=board_id,
            summary=f"skill {skill.slug} unbound",
        )

    # --- catalog -------------------------------------------------------------

    async def activate_catalog(
        self, workspace_id: uuid.UUID, catalog_id: str, user_id: uuid.UUID
    ) -> tuple[Skill, bool]:
        """Idempotent copy-in: the entry becomes an independent workspace
        skill with its first version already published."""
        entry = get_catalog_entry(catalog_id)
        if entry is None:
            raise ResourceNotFoundError("Skill catalog entry not found")

        existing = await self._find_skill_detail(workspace_id, catalog_id)
        if existing is not None:
            if existing.archived_at is not None:
                # Re-activation is the ONE implicit unarchive: the workspace
                # copy comes back live, with no new version stacked. Same
                # audit trail as the explicit endpoint — a skill reappearing
                # in the listing with no activity row is an audit hole.
                await self.repo.update(existing, archived_at=None, archived_by=None)
                await self._record_event(existing, "unarchived", user_id)
                await self.activity.record(
                    workspace_id=workspace_id,
                    actor_id=user_id,
                    entity_type=ActivityEntityType.skill,
                    entity_id=existing.id,
                    message_key=None,
                    message_params=None,
                    action=ActivityAction.unarchived,
                    summary=f"skill {existing.slug} unarchived via catalog activation",
                )
                return await self.get_skill_detail(workspace_id, catalog_id), False
            return existing, False

        bundle = await self._accept_bundle(
            workspace_id,
            [SkillFile(path=f.path, content=f.content) for f in entry.files],
        )
        manifest = bundle.manifest
        name, description = manifest.name, manifest.description
        try:
            skill = await self._insert_skill(
                workspace_id=workspace_id,
                slug=catalog_id,
                name=name,
                description=description,
                origin=f"catalog:{catalog_id}@{entry.catalog_version}",
                created_by=user_id,
            )
        except _SkillSlugTaken:
            return await self.get_skill_detail(workspace_id, catalog_id), False
        version = await self._create_next_version(
            skill,
            **await self._stored_bundle_columns(workspace_id, bundle),
            status=SkillVersionStatus.published.value,
            created_by_user_id=user_id,
            provenance=await self._actor_snapshot(user_id),
        )
        await self.repo.update(skill, latest_published_version=version.version)
        _warn_prose_outside_toolsets(
            catalog_id, version.version, bundle.entries, manifest.toolsets
        )
        await self._record_event(
            skill,
            "authored",
            user_id,
            version=version,
            details={"origin": skill.origin},
        )
        await self._record_event(
            skill,
            "published",
            user_id,
            version=version,
            details={"origin": skill.origin},
        )
        await self.activity.record(
            workspace_id=workspace_id,
            actor_id=user_id,
            entity_type=ActivityEntityType.skill,
            entity_id=skill.id,
            # No message_key: v1 skill events render the summary fallback (the
            # localization pass rides with the W2 proposals slice).
            message_key=None,
            message_params=None,
            action=ActivityAction.created,
            summary=f"skill {skill.slug} activated from catalog",
        )
        return await self.get_skill_detail(workspace_id, catalog_id), True

    async def activate_catalog_skill(
        self, workspace_id: uuid.UUID, catalog_id: str, user_id: uuid.UUID
    ) -> Skill:
        skill, _ = await self.activate_catalog(workspace_id, catalog_id, user_id)
        return skill

    # --- import --------------------------------------------------------------

    async def land_imported_draft(
        self,
        workspace_id: uuid.UUID,
        slug: str,
        files: list[SkillFile],
        user_id: uuid.UUID,
        *,
        origin: str,
        source: dict,
    ) -> tuple[Skill, SkillVersion]:
        """An imported bundle as the next draft at `slug`, creating the skill
        with `origin` when the slug is free. Never published, never bound.
        `source` is kept in the version's provenance beside the actor.

        A skill already at `slug` takes the draft only when it has this origin
        and is not archived, and is otherwise left as it is.
        """
        bundle = await self._accept_bundle(workspace_id, files)
        skill = await self._create_imported_skill_at_free_slug(
            workspace_id, slug, bundle.manifest, user_id, origin
        )
        lands_as_new_skill = skill is not None
        if skill is None:
            # Whatever an earlier read said of this slug, the row is judged
            # as it is once locked.
            skill = await self._lock_skill(workspace_id, slug)
            source_owner = source["source"].partition("/")[0]
            ensure_import_may_land_on(skill, origin, source_owner)
        latest_published = await self._latest_published(skill)
        row = await self._create_next_version(
            skill,
            **await self._stored_bundle_columns(workspace_id, bundle),
            status=SkillVersionStatus.draft.value,
            created_by_user_id=user_id,
            base_version=latest_published.version if latest_published else None,
            provenance={**await self._actor_snapshot(user_id), "source": source},
        )
        await self._record_event(
            skill, "imported", user_id, version=row, details={"origin": origin}
        )
        await self.activity.record(
            workspace_id=workspace_id,
            actor_id=user_id,
            entity_type=ActivityEntityType.skill,
            entity_id=skill.id,
            # Not told from the number: a new skill at an emptied slug is
            # numbered above the drafts discarded there.
            action=(
                ActivityAction.created if lands_as_new_skill else ActivityAction.updated
            ),
            message_key="activity.skill.imported",
            message_params={
                "skill_slug": skill.slug,
                "skill_name": skill.name,
                "skill_version": row.version,
                "credential_kind": _credential_kind(),
            },
            summary=f"skill {skill.slug} version {row.version} imported as a draft",
        )
        return skill, row

    async def _create_imported_skill_at_free_slug(
        self,
        workspace_id: uuid.UUID,
        slug: str,
        manifest: SkillManifest,
        user_id: uuid.UUID,
        origin: str,
    ) -> Skill | None:
        """None when the slug is taken, also by a skill created since the
        lookup. Looked up under the row lock: a skill a discard empties while
        this waits has left its slug free."""
        if await self._lock_skill_if_in_use(workspace_id, slug) is not None:
            return None
        try:
            return await self._insert_skill(
                workspace_id=workspace_id,
                slug=slug,
                name=manifest.name,
                description=manifest.description,
                origin=origin,
                created_by=user_id,
            )
        except _SkillSlugTaken:
            return None

    async def store_upstream_check(
        self, workspace_id: uuid.UUID, slug: str, check: dict | None
    ) -> None:
        skill = await self._lock_skill(workspace_id, slug)
        if skill.upstream_check != check:
            # A bare None would be stored as the JSON value `null`, not as NULL.
            await self.repo.update(
                skill, upstream_check=check if check is not None else null()
            )

    async def store_upstream_check_if_current(
        self, skill_id: uuid.UUID, slug: str, compared_version: int, check: dict
    ) -> None:
        """GitHub is read without the row lock, so meanwhile the skill may have
        been emptied, taken over or imported again. The answer is stored only
        on the skill it compared, while the version it compared is still that
        skill's newest import."""
        await self.repo.get_for_update(skill_id)
        skill = await self.repo.get_detail_by_id(skill_id)
        compared = newest_imported_version(skill) if skill is not None else None
        if (
            skill is None
            or await self.repo.is_emptied(skill.id)
            or skill.slug != slug
            or compared is None
            or compared.version != compared_version
        ):
            raise ConflictError(
                f"Skill {slug} changed while it was being checked; check it again",
                error_code=UPSTREAM_CHECK_SUPERSEDED_ERROR_CODE,
            )
        await self.repo.update(skill, upstream_check=check)

    # --- internal ------------------------------------------------------------

    async def _accept_bundle(
        self,
        workspace_id: uuid.UUID,
        files: list[SkillFile],
        carried_entries: list[dict] | None = None,
    ) -> AcceptedBundle:
        """Every write path's way in: each sent file becomes its stored entry
        and the bundle is held to the rails. Writes nothing. `carried_entries`
        are a base version's stored entries, kept as they are."""
        carried_entries = carried_entries or []
        ensure_caps_before_decoding(files, len(carried_entries))
        held_blob_sizes = await self.blobs.sizes_by_digest(
            workspace_id, {file.sha256 for file in files if file.sha256 is not None}
        )
        normalised = [normalise_file(file, held_blob_sizes) for file in files]
        entries = carried_entries + [file.entry for file in normalised]
        return AcceptedBundle(
            entries=entries,
            manifest=validate_manifest(entries),
            new_blob_payloads={
                file.entry["sha256"]: file.new_blob_payload
                for file in normalised
                if file.new_blob_payload is not None
            },
        )

    async def _stored_bundle_columns(
        self, workspace_id: uuid.UUID, bundle: AcceptedBundle
    ) -> dict:
        """The version columns a bundle fills, with its new binaries stored
        first so no version row can name a blob that is not there."""
        await self.blobs.put(workspace_id, bundle.new_blob_payloads)
        return {
            "files": bundle.entries,
            "declared_toolsets": bundle.manifest.declared_toolsets,
            "content_hash": bundle.content_hash,
        }

    async def _blob_payloads(
        self, workspace_id: uuid.UUID, digests: set[str]
    ) -> dict[str, bytes]:
        payloads = await self.blobs.payloads_by_digest(workspace_id, digests)
        missing = digests - payloads.keys()
        if missing:
            raise RuntimeError(
                f"skill_blobs holds no row for {len(missing)} digest(s) a "
                "skill version references"
            )
        return payloads

    async def _get_skill(self, workspace_id: uuid.UUID, slug: str) -> Skill:
        skill = await self.repo.get_by_slug(workspace_id, slug)
        if skill is None:
            raise ResourceNotFoundError("Skill not found")
        return skill

    async def _lock_skill(self, workspace_id: uuid.UUID, slug: str) -> Skill:
        """For the writers that decide from the latest published version:
        taken before their first read of it, held to the end of the request."""
        skill = await self._lock_skill_if_in_use(workspace_id, slug)
        if skill is None:
            raise ResourceNotFoundError("Skill not found")
        return skill

    async def _lock_skill_if_in_use(
        self, workspace_id: uuid.UUID, slug: str
    ) -> Skill | None:
        """None when no skill is at the slug or the one there is emptied."""
        skill = await self.repo.get_by_slug(workspace_id, slug)
        if skill is None:
            return None
        skill = await self.repo.get_for_update(skill.id)
        # Asked again once the lock is held: a discard this waited behind may
        # have emptied the skill.
        if await self.repo.is_emptied(skill.id):
            return None
        return skill

    async def _lock_row_at_slug(self, workspace_id: uuid.UUID, slug: str) -> Skill:
        """The row holding the slug, emptied or not, locked like `_lock_skill`."""
        skill = await self.repo.get_row_by_slug(workspace_id, slug)
        if skill is None:
            raise ResourceNotFoundError("Skill not found")
        return await self.repo.get_for_update(skill.id)

    async def _latest_published(self, skill: Skill) -> SkillVersion | None:
        """None when the pointer is null or names no published row (an old
        row, a manual repair): there is then no current latest to compare
        with or take over from."""
        if skill.latest_published_version is None:
            return None
        row = await self.versions.get_by_number(
            skill.id, skill.latest_published_version
        )
        if row is None or row.status != SkillVersionStatus.published.value:
            return None
        return row

    async def _actor_snapshot(self, user_id: uuid.UUID) -> dict:
        from app.core.auth import (
            current_agent_id,
            current_api_key_id,
            current_authentication_method,
        )
        from app.repositories.agents.agent import AgentRepository
        from app.repositories.user import UserRepository

        user = await UserRepository(self.db).get_by_id(user_id)
        agent_id = current_agent_id.get()
        agent = await AgentRepository(self.db).get_by_id(agent_id) if agent_id else None
        credential_id = current_api_key_id.get()
        return {
            "user_id": str(user_id),
            "user_name": user.name if user else None,
            "agent_id": str(agent_id) if agent_id else None,
            "agent_name": agent.name if agent else None,
            "credential_id": str(credential_id) if credential_id else None,
            "authentication_method": current_authentication_method.get(),
        }

    async def _record_event(
        self,
        skill: Skill,
        event_type: str,
        user_id: uuid.UUID,
        *,
        version: SkillVersion | None = None,
        reason: str | None = None,
        details: dict | None = None,
    ) -> None:
        await self.audit.create(
            skill_id=skill.id,
            version=version.version if version else None,
            event_type=event_type,
            actor=await self._actor_snapshot(user_id),
            reason=reason,
            details=details,
        )

    async def reject_version(
        self,
        workspace_id: uuid.UUID,
        slug: str,
        version: int,
        user_id: uuid.UUID,
        *,
        approval_id: uuid.UUID,
        reason: str | None = None,
    ) -> SkillVersion:
        skill = await self._get_skill(workspace_id, slug)
        row = await self.get_version(workspace_id, slug, version)
        if row.status == SkillVersionStatus.rejected.value:
            return row
        row = await self.versions.update(row, status=SkillVersionStatus.rejected.value)
        await self._record_event(
            skill,
            "rejected",
            user_id,
            version=row,
            reason=reason,
            details={"approval_id": str(approval_id)},
        )
        return row

    async def _validate_base_version(
        self, skill: Skill, base_version: int | None
    ) -> SkillVersion | None:
        """Returns the base version, None when none was named."""
        base = (
            await self.versions.get_by_number(skill.id, base_version)
            if base_version is not None
            else None
        )
        if base_version is not None and base is None:
            raise ValidationError("Base skill version not found")
        ensure_base_is_current(skill, base_version)
        return base

    async def _insert_skill(self, **columns) -> Skill:
        """The one way a skill comes to be at a slug, on every create path:
        a new row, or the emptied row already holding the slug."""
        try:
            # Savepoint so only the refused INSERT is undone: the callers
            # that answer with the existing skill keep using this session.
            async with self.db.begin_nested():
                return await self.repo.create(**columns)
        except IntegrityError as error:
            if not any(
                wording in str(error.orig) for wording in SKILL_SLUG_COLLISION_WORDINGS
            ):
                raise
        return await self._take_over_emptied_skill(**columns)

    async def _take_over_emptied_skill(self, **columns) -> Skill:
        """The emptied row holding the slug becomes the new skill: same id,
        so the numbers it issued stay issued, and nothing else of what it was.
        Its history stays, set apart from the new skill's by a `taken_over`
        event telling what the row was."""
        slug_holder = await self.repo.get_row_by_slug(
            columns["workspace_id"], columns["slug"]
        )
        skill = await self.repo.get_for_update(slug_holder.id)
        if not await self.repo.is_emptied(skill.id):
            raise _SkillSlugTaken
        what_it_was = {
            "previous_name": skill.name,
            "previous_created_by": (
                str(skill.created_by) if skill.created_by is not None else None
            ),
            "previous_created_at": skill.created_at.isoformat(),
        }
        # Only a bind that raced the discard before binds took the row lock can
        # have left one: the new skill starts bound to no board.
        await self.bindings.delete_for_skill(skill.id)
        as_a_new_row = {
            "origin": None,
            "latest_published_version": None,
            # A bare None would be stored as the JSON value `null`, not as NULL.
            "upstream_check": null(),
            "created_at": func.now(),
        }
        skill = await self.repo.update(skill, **{**as_a_new_row, **columns})
        await self._record_event(
            skill, "taken_over", columns["created_by"], details=what_it_was
        )
        return skill

    async def _create_next_version(self, skill: Skill, **fields) -> SkillVersion:
        """Insert the next version number, read then written, and raise the
        skill's high-water mark to it. The skill row lock keeps its holders
        apart; the unique constraint is the backstop for a writer that did
        not take it."""
        next_version = await self.versions.max_version(skill.id) + 1
        try:
            # Savepoint so only the failed INSERT is undone: a failed flush
            # outside one expires every loaded row, and the conflict below
            # still reads the skill. The request rolls back on it either way.
            async with self.db.begin_nested():
                row = await self.versions.create(
                    skill_id=skill.id, version=next_version, **fields
                )
            await self.repo.update(skill, version_high_water=next_version)
            return row
        except IntegrityError as error:
            if not any(
                wording in str(error.orig)
                for wording in VERSION_NUMBER_COLLISION_WORDINGS
            ):
                raise
            raise ConflictError(
                f"Version {next_version} of skill {skill.slug} was taken by "
                "another writer; read the skill again and retry",
                error_code=VERSION_NUMBER_TAKEN_ERROR_CODE,
                context={"version": next_version},
            ) from None

    async def record_approval(
        self,
        workspace_id: uuid.UUID,
        slug: str,
        version: int,
        user_id: uuid.UUID,
        *,
        approval_id: uuid.UUID,
        reason: str | None = None,
    ) -> None:
        skill = await self._get_skill(workspace_id, slug)
        row = await self.get_version(workspace_id, slug, version)
        await self._record_event(
            skill,
            "approved",
            user_id,
            version=row,
            reason=reason,
            details={"approval_id": str(approval_id)},
        )
