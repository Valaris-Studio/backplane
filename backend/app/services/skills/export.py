# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""A skill version as the folder it was stored from, zipped.

The zip holds the stored files and nothing else, rooted at `<slug>/`.
Anything worth telling the person exporting travels beside the zip as
warning codes, never inside the folder.
"""

import io
import uuid
import zipfile
from collections.abc import Mapping
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.skills.skill import SkillVersion
from app.services.skills.file_entries import (
    blob_digest,
    blob_digests,
    is_executable,
)
from app.services.skills.skill_service import SkillService, stored_manifest

NAME_DIFFERS_FROM_FOLDER = "name_differs_from_folder"
INCOMPLETE_IMPORT = "incomplete_import"

# The earliest moment a zip entry can carry. Every entry gets it so the same
# version always exports to the same bytes, whenever it is asked for.
ZIP_EPOCH = (1980, 1, 1, 0, 0, 0)
UNIX_REGULAR_FILE = 0o100644
UNIX_EXECUTABLE_FILE = 0o100755
# `unzip` applies an entry's mode bits only when the entry says it was made
# on Unix, and Python would otherwise record the server's platform.
ZIP_CREATED_ON_UNIX = 3


@dataclass(frozen=True)
class SkillExport:
    # As stored, which is not always how the request spelled it.
    slug: str
    zip_bytes: bytes
    warnings: list[str]


def _file_bytes(entry: dict, blob_payloads: Mapping[str, bytes]) -> bytes:
    digest = blob_digest(entry)
    if digest is None:
        return entry["content"].encode("utf-8")
    return blob_payloads[digest]


def build_skill_zip(
    slug: str, entries: list[dict], blob_payloads: Mapping[str, bytes]
) -> bytes:
    """Deterministic: the same entries and payloads give the same bytes."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for entry in sorted(entries, key=lambda e: e["path"].encode("utf-8")):
            info = zipfile.ZipInfo(f"{slug}/{entry['path']}", date_time=ZIP_EPOCH)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = ZIP_CREATED_ON_UNIX
            mode = UNIX_EXECUTABLE_FILE if is_executable(entry) else UNIX_REGULAR_FILE
            # The Unix mode lives in the high 16 bits of the external attributes.
            info.external_attr = mode << 16
            archive.writestr(info, _file_bytes(entry, blob_payloads))
    return buffer.getvalue()


def export_warnings(slug: str, version: SkillVersion) -> list[str]:
    warnings = []
    manifest = stored_manifest(version)
    if manifest is None or manifest.name != slug:
        warnings.append(NAME_DIFFERS_FROM_FOLDER)
    import_source = (version.provenance or {}).get("source") or {}
    if import_source.get("incomplete") is True:
        warnings.append(INCOMPLETE_IMPORT)
    return warnings


async def export_skill_version(
    db: AsyncSession, workspace_id: uuid.UUID, slug: str, version: int
) -> SkillExport:
    service = SkillService(db)
    skill, row = await service.get_version_with_skill(workspace_id, slug, version)
    stored_slug = skill.slug
    blob_payloads = await service.blobs.payloads_by_digest(
        workspace_id, blob_digests(row.files)
    )
    return SkillExport(
        slug=stored_slug,
        zip_bytes=build_skill_zip(stored_slug, row.files, blob_payloads),
        warnings=export_warnings(stored_slug, row),
    )
