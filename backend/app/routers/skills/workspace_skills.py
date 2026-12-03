# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Workspace skill registry + starter catalog.

Reads are member-gated, and an agent key may read too — a runner materializing
a board's skills has to fetch the bundles it was pointed at.

Mutations are `get_workspace_skill_writer` (admin, or member under the
`trusted_team` skills policy) + `forbid_agent_callers`. Skills steer future agent
behavior, so an agent must never author the instructions that govern it —
agent-originated changes arrive via the approvals path (W2 proposals), never
by writing here directly.

`save` is the one write both reach: the service publishes for a caller who may
write skills and files a proposal for an agent-linked key.
"""

import json
import uuid
from typing import Annotated

import httpx
from fastapi import APIRouter, Depends, Path, Query, Response, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import forbid_agent_callers
from app.core.workspace import (
    WorkspaceContext,
    get_workspace,
    get_workspace_member,
    get_workspace_skill_writer,
)
from app.database import get_db
from app.schemas.skills.skill import (
    SkillAuditPageRead,
    SkillCatalogEntryRead,
    SkillChangeReason,
    SkillCreate,
    SkillCreatedRead,
    SkillDiffRead,
    SkillProposalCreate,
    SkillProposalRead,
    SkillRead,
    SkillSave,
    SkillSaveRead,
    SkillVersionCreate,
    SkillVersionCreatedRead,
    SkillVersionDetailRead,
    SkillVersionPageRead,
    SkillVersionRead,
)
from app.schemas.skills.skill_import import (
    SkillImportCandidates,
    SkillImportReceipt,
    SkillImportRequest,
    SkillImportSourcesRead,
    SkillUpstreamCheckRead,
)
from app.schemas.bounded import Str255
from app.services.skills.catalog import SKILL_CATALOG
from app.services.skills.export import export_skill_version
from app.services.skills.history import SkillHistoryService
from app.services.skills.import_sources import read_import_sources
from app.services.skills.import_service import (
    SkillImportService,
    get_skill_import_http_client,
    read_skill_upstream,
    read_upstream_tip,
)
from app.services.skills.skill_service import (
    BinaryFilesAs,
    SkillService,
    build_linted_version_read,
    build_skill_read,
)
from app.services.storage.local import STORED_FILE_CSP, content_disposition
from app.utils import SLUG_FORMAT

router = APIRouter(prefix="/api/workspaces/{slug}/skills", tags=["skills"])

# Version numbers live in a Postgres INTEGER: past its range the lookup is a
# database error, not a missing version.
POSTGRES_INTEGER_MAX = 2**31 - 1
SkillVersionNumber = Annotated[int, Path(ge=1, le=POSTGRES_INTEGER_MAX)]
# A save may create the skill, so its slug is held to what `SkillCreate` accepts.
CreatableSkillSlug = Annotated[Str255, Path(pattern=SLUG_FORMAT.pattern)]
# GZipMiddleware leaves a response alone once it names an encoding: fonts and
# archives gain nothing from gzip, and a download keeps its Content-Length.
UNCOMPRESSED = "identity"

async def release_connection_before_reading_github(db: AsyncSession) -> None:
    # Reading GitHub can take a minute, and the read-only transaction the auth
    # dependencies opened would hold a pooled connection for all of it.
    await db.commit()


catalog_router = APIRouter(
    prefix="/api/workspaces/{slug}/skill-catalog", tags=["skills"]
)
sources_router = APIRouter(
    prefix="/api/workspaces/{slug}/skill-sources", tags=["skills"]
)


@router.get("")
async def list_skills(
    include_archived: bool = Query(default=False),
    ctx: WorkspaceContext = Depends(get_workspace),
    db: AsyncSession = Depends(get_db, scope="function"),
) -> dict:
    """Listing items are METADATA only — file contents never ride here."""
    service = SkillService(db)
    skills = await service.list_skills(
        ctx.workspace.id, include_archived=include_archived
    )
    return {
        "skills": [item.model_dump(mode="json") for item in skills],
        "count": len(skills),
    }


@router.post("", dependencies=[Depends(forbid_agent_callers)])
async def create_skill(
    data: SkillCreate,
    ctx: WorkspaceContext = Depends(get_workspace_skill_writer),
    db: AsyncSession = Depends(get_db, scope="function"),
) -> JSONResponse:
    """Create a skill with its files as its first version, a draft. That
    version is numbered above every number the slug's emptied skill issued,
    so it is 1 only at a slug never used.

    Idempotent on slug: an existing slug returns the existing skill (200)
    untouched instead of a 409 — agents retry, and a retry must not stack
    versions.
    """
    service = SkillService(db)
    skill, created, warnings = await service.get_or_create_skill(
        ctx.workspace.id, data, ctx.user.id
    )
    return JSONResponse(
        SkillCreatedRead(
            **build_skill_read(skill).model_dump(), warnings=warnings
        ).model_dump(mode="json"),
        status_code=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
    )


@router.post("/proposals")
async def propose_skill(
    data: SkillProposalCreate,
    ctx: WorkspaceContext = Depends(get_workspace),
    db: AsyncSession = Depends(get_db, scope="function"),
) -> JSONResponse:
    """Agent proposal path: a 'proposed' version + pending approval in one
    call. Member-gated, agent-caller required (the service raises the 403).

    Declared BEFORE the /{skill_slug} routes — a literal segment swallowed by
    the catch-all surfaces as a 405.
    """
    service = SkillService(db)
    proposal, created = await service.propose_skill(
        ctx.workspace.id, data, ctx.user.id
    )
    return JSONResponse(
        SkillProposalRead.model_validate(proposal).model_dump(mode="json"),
        status_code=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
    )


@router.post(
    "/import",
    response_model=SkillImportReceipt | SkillImportCandidates,
    status_code=status.HTTP_201_CREATED,
    responses={
        status.HTTP_200_OK: {
            "model": SkillImportReceipt | SkillImportCandidates,
            "description": (
                "Nothing was written: no `path` was given, so the skills found "
                "are listed; or the skill is already imported as it is upstream"
            ),
        }
    },
    dependencies=[Depends(forbid_agent_callers)],
)
async def import_skill(
    data: SkillImportRequest,
    response: Response,
    ctx: WorkspaceContext = Depends(get_workspace_member),
    db: AsyncSession = Depends(get_db, scope="function"),
    http_client: httpx.AsyncClient = Depends(get_skill_import_http_client),
) -> SkillImportReceipt | SkillImportCandidates:
    """Import one skill directory of a public GitHub repository as a draft.

    Open to members under either skills policy, unlike the other skill
    writes: a draft is run by nobody until someone who may publish does so.
    """
    importer = SkillImportService(db)
    workspace_id, user_id = ctx.workspace.id, ctx.user.id
    prepared = await importer.prepare(workspace_id, user_id, data)
    await release_connection_before_reading_github(db)
    upstream = await read_skill_upstream(http_client, prepared)
    outcome, written = await importer.land(workspace_id, user_id, prepared, upstream)
    if not written:
        response.status_code = status.HTTP_200_OK
    return outcome


@router.get("/{skill_slug}", response_model=SkillRead)
async def get_skill(
    skill_slug: str,
    ctx: WorkspaceContext = Depends(get_workspace),
    db: AsyncSession = Depends(get_db, scope="function"),
) -> SkillRead:
    service = SkillService(db)
    return build_skill_read(
        await service.get_skill_detail(ctx.workspace.id, skill_slug)
    )


@router.post(
    "/{skill_slug}/save",
    response_model=SkillSaveRead,
    status_code=status.HTTP_201_CREATED,
    responses={
        status.HTTP_200_OK: {
            "model": SkillSaveRead,
            "description": (
                "Nothing was written: the latest published version already "
                "has these bytes, or the same proposal is still pending"
            ),
        }
    },
)
async def save_skill(
    skill_slug: CreatableSkillSlug,
    data: SkillSave,
    response: Response,
    ctx: WorkspaceContext = Depends(get_workspace),
    db: AsyncSession = Depends(get_db, scope="function"),
) -> SkillSaveRead:
    """Create the skill or add a version from what changed since
    `base_version`, in one call. The caller decides the outcome: `published`
    for whoever may write skills here, `pending_review` for an agent-linked
    key."""
    service = SkillService(db)
    outcome, written = await service.save_skill(
        ctx.workspace.id, skill_slug, data, ctx.user.id, ctx.membership.role
    )
    if not written:
        response.status_code = status.HTTP_200_OK
    return outcome


@router.post(
    "/{skill_slug}/archive",
    response_model=SkillRead,
    dependencies=[Depends(forbid_agent_callers)],
)
async def archive_skill(
    skill_slug: str,
    ctx: WorkspaceContext = Depends(get_workspace_skill_writer),
    db: AsyncSession = Depends(get_db, scope="function"),
) -> SkillRead:
    """Soft-archive: hides from the default listing, blocks new binds and
    proposals. Idempotent — re-archiving returns the skill unchanged."""
    service = SkillService(db)
    return build_skill_read(
        await service.archive_skill(ctx.workspace.id, skill_slug, ctx.user.id)
    )


@router.post(
    "/{skill_slug}/unarchive",
    response_model=SkillRead,
    dependencies=[Depends(forbid_agent_callers)],
)
async def unarchive_skill(
    skill_slug: str,
    ctx: WorkspaceContext = Depends(get_workspace_skill_writer),
    db: AsyncSession = Depends(get_db, scope="function"),
) -> SkillRead:
    service = SkillService(db)
    return build_skill_read(
        await service.unarchive_skill(ctx.workspace.id, skill_slug, ctx.user.id)
    )


@router.post(
    "/{skill_slug}/upstream-check",
    response_model=SkillUpstreamCheckRead,
    dependencies=[Depends(forbid_agent_callers)],
)
async def check_skill_upstream(
    skill_slug: str,
    ctx: WorkspaceContext = Depends(get_workspace_member),
    db: AsyncSession = Depends(get_db, scope="function"),
    http_client: httpx.AsyncClient = Depends(get_skill_import_http_client),
) -> SkillUpstreamCheckRead:
    """Compare an imported skill with its source on GitHub, when a person
    asks. Open to whoever may import; the answer is kept on the skill for
    every reader and nothing else is written. When the skill changed while
    GitHub was read, nothing is kept: 409 `upstream_check_superseded`."""
    checker = SkillImportService(db)
    prepared = await checker.prepare_upstream_check(
        ctx.workspace.id, ctx.user, skill_slug
    )
    await release_connection_before_reading_github(db)
    upstream = await read_upstream_tip(http_client, prepared.source)
    return await checker.record_upstream_check(prepared, upstream)


@router.get("/{skill_slug}/versions", response_model=SkillVersionPageRead)
async def list_skill_versions(
    skill_slug: str,
    limit: int = Query(default=50, ge=1, le=100),
    before_version: int | None = Query(default=None, ge=1, le=POSTGRES_INTEGER_MAX),
    ctx: WorkspaceContext = Depends(get_workspace),
    db: AsyncSession = Depends(get_db, scope="function"),
) -> SkillVersionPageRead:
    return await SkillHistoryService(db).list_versions(
        ctx.workspace.id, skill_slug, limit=limit, before_version=before_version
    )


@router.get("/{skill_slug}/diff", response_model=SkillDiffRead)
async def diff_skill_versions(
    skill_slug: str,
    from_version: int = Query(ge=1, le=POSTGRES_INTEGER_MAX),
    to_version: int = Query(ge=1, le=POSTGRES_INTEGER_MAX),
    ctx: WorkspaceContext = Depends(get_workspace),
    db: AsyncSession = Depends(get_db, scope="function"),
) -> SkillDiffRead:
    return await SkillHistoryService(db).diff(
        ctx.workspace.id, skill_slug, from_version, to_version
    )


@router.get("/{skill_slug}/history", response_model=SkillAuditPageRead)
async def list_skill_history(
    skill_slug: str,
    limit: int = Query(default=50, ge=1, le=100),
    before_id: uuid.UUID | None = None,
    ctx: WorkspaceContext = Depends(get_workspace),
    db: AsyncSession = Depends(get_db, scope="function"),
) -> SkillAuditPageRead:
    return await SkillHistoryService(db).list_events(
        ctx.workspace.id, skill_slug, limit=limit, before_id=before_id
    )


@router.get(
    "/{skill_slug}/versions/{version}", response_model=SkillVersionDetailRead
)
async def get_skill_version(
    skill_slug: str,
    version: SkillVersionNumber,
    response: Response,
    binary: BinaryFilesAs | None = Query(
        default=None,
        description=(
            "How binary files are returned: `manifest` gives their digest and "
            "size, `base64` adds their bytes as `content_base64`. Required "
            "when the version has a binary file (409 "
            "`binary_files_need_newer_client` otherwise)."
        ),
    ),
    ctx: WorkspaceContext = Depends(get_workspace),
    db: AsyncSession = Depends(get_db, scope="function"),
) -> SkillVersionDetailRead:
    """The complete version bundle, served verbatim."""
    if binary == "base64":
        response.headers["Content-Encoding"] = UNCOMPRESSED
    return await SkillService(db).get_version_detail(
        ctx.workspace.id, skill_slug, version, binary
    )


@router.get(
    "/{skill_slug}/versions/{version}/files/{file_path:path}",
    response_class=Response,
    responses={
        status.HTTP_200_OK: {
            "content": {"application/octet-stream": {}},
            "description": "The file's exact bytes, text or binary, as a download",
        }
    },
)
async def get_skill_version_file(
    skill_slug: str,
    version: SkillVersionNumber,
    file_path: str,
    ctx: WorkspaceContext = Depends(get_workspace),
    db: AsyncSession = Depends(get_db, scope="function"),
) -> Response:
    file_bytes = await SkillService(db).get_file_bytes(
        ctx.workspace.id, skill_slug, version, file_path
    )
    return Response(
        file_bytes,
        media_type="application/octet-stream",
        # The headers of `hardened_file_response`, for bytes held in the
        # database instead of a file on disk.
        headers={
            "Content-Encoding": UNCOMPRESSED,
            "Content-Disposition": content_disposition(
                file_path.rsplit("/", 1)[-1], inline=False
            ),
            # A stored file is never rendered by the browser, whatever it holds.
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": STORED_FILE_CSP,
        },
    )


@router.get(
    "/{skill_slug}/versions/{version}/export",
    response_class=Response,
    responses={
        status.HTTP_200_OK: {
            "content": {"application/zip": {}},
            "description": (
                "The version's stored files, byte for byte, as a zip rooted "
                "at the skill slug. `X-Skill-Export-Warnings`, when present, "
                "is a JSON array of warning codes."
            ),
        }
    },
)
async def export_skill_version_folder(
    skill_slug: str,
    version: SkillVersionNumber,
    ctx: WorkspaceContext = Depends(get_workspace),
    db: AsyncSession = Depends(get_db, scope="function"),
) -> Response:
    exported = await export_skill_version(db, ctx.workspace.id, skill_slug, version)
    headers = {
        "Content-Disposition": f'attachment; filename="{exported.slug}-v{version}.zip"',
        "X-Content-Type-Options": "nosniff",
    }
    if exported.warnings:
        headers["X-Skill-Export-Warnings"] = json.dumps(exported.warnings)
    return Response(exported.zip_bytes, media_type="application/zip", headers=headers)


@router.post(
    "/{skill_slug}/versions",
    response_model=SkillVersionCreatedRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(forbid_agent_callers)],
)
async def create_skill_version(
    skill_slug: str,
    data: SkillVersionCreate,
    ctx: WorkspaceContext = Depends(get_workspace_skill_writer),
    db: AsyncSession = Depends(get_db, scope="function"),
) -> SkillVersionCreatedRead:
    service = SkillService(db)
    version, warnings = await service.create_version(
        ctx.workspace.id,
        skill_slug,
        data.files,
        ctx.user.id,
        reason=data.reason,
        base_version=data.base_version,
    )
    return SkillVersionCreatedRead(
        **build_linted_version_read(version).model_dump(), warnings=warnings
    )


@router.delete(
    "/{skill_slug}/versions/{version}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(forbid_agent_callers)],
)
async def discard_skill_draft(
    skill_slug: str,
    version: SkillVersionNumber,
    ctx: WorkspaceContext = Depends(get_workspace_member),
    db: AsyncSession = Depends(get_db, scope="function"),
) -> None:
    """Discard an unpublished draft: for whoever may write skills, and for
    the draft's author. Idempotent for whoever may write skills and for
    someone with a draft of their own at the skill: a version already gone is
    a 204. Anyone else gets the 404 of a slug never used."""
    await SkillService(db).discard_draft(
        ctx.workspace.id, skill_slug, version, ctx.user.id, ctx.membership.role
    )


@router.post(
    "/{skill_slug}/versions/{version}/publish",
    response_model=SkillVersionRead,
    dependencies=[Depends(forbid_agent_callers)],
)
async def publish_skill_version(
    skill_slug: str,
    version: SkillVersionNumber,
    data: SkillChangeReason | None = None,
    ctx: WorkspaceContext = Depends(get_workspace_skill_writer),
    db: AsyncSession = Depends(get_db, scope="function"),
) -> SkillVersionRead:
    service = SkillService(db)
    return build_linted_version_read(
        await service.publish_version(
            ctx.workspace.id,
            skill_slug,
            version,
            ctx.user.id,
            reason=data.reason if data else None,
        )
    )


@router.post(
    "/{skill_slug}/versions/{version}/restore",
    response_model=SkillVersionRead,
    status_code=status.HTTP_201_CREATED,
    responses={
        status.HTTP_200_OK: {
            "model": SkillVersionRead,
            "description": "The latest published version already has these bytes",
        }
    },
    dependencies=[Depends(forbid_agent_callers)],
)
async def restore_skill_version(
    skill_slug: str,
    version: SkillVersionNumber,
    response: Response,
    data: SkillChangeReason | None = None,
    ctx: WorkspaceContext = Depends(get_workspace_skill_writer),
    db: AsyncSession = Depends(get_db, scope="function"),
) -> SkillVersionRead:
    """Publish an earlier published version's bytes as a new version.

    Idempotent: when the latest published version already carries those bytes
    nothing is written and it is returned with a 200.
    """
    service = SkillService(db)
    latest, restored = await service.restore_version(
        ctx.workspace.id,
        skill_slug,
        version,
        ctx.user.id,
        reason=data.reason if data else None,
    )
    if not restored:
        response.status_code = status.HTTP_200_OK
    return build_linted_version_read(latest)


@catalog_router.get("")
async def list_skill_catalog(
    ctx: WorkspaceContext = Depends(get_workspace),
) -> dict:
    return {
        "entries": [
            SkillCatalogEntryRead.model_validate(entry).model_dump()
            for entry in SKILL_CATALOG
        ]
    }


@catalog_router.post(
    "/{catalog_id}/activate", dependencies=[Depends(forbid_agent_callers)]
)
async def activate_catalog_skill(
    catalog_id: str,
    ctx: WorkspaceContext = Depends(get_workspace_skill_writer),
    db: AsyncSession = Depends(get_db, scope="function"),
) -> JSONResponse:
    """Copy a catalog entry into the workspace as its first version,
    published (numbered as `create_skill` numbers it). Idempotent:
    re-activation returns the existing workspace copy (200) untouched."""
    service = SkillService(db)
    skill, created = await service.activate_catalog(
        ctx.workspace.id, catalog_id, ctx.user.id
    )
    return JSONResponse(
        build_skill_read(skill).model_dump(mode="json"),
        status_code=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
    )


@sources_router.get("", response_model=SkillImportSourcesRead)
async def list_skill_sources(
    ctx: WorkspaceContext = Depends(get_workspace),
) -> SkillImportSourcesRead:
    """The suggested repositories to import from. Every member reads it,
    viewers too: importing stays gated on its own route."""
    return read_import_sources()
