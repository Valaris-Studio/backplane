# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid
from datetime import datetime
from typing import Literal

from pydantic import Field, field_validator

from app.core.json_response import UTCModel
from app.schemas.bounded import Str255, Str1024
from app.utils import SLUG_FORMAT


class SkillImportRequest(UTCModel):
    """`source` names a public GitHub repository: `owner/repo`,
    `owner/repo@ref`, or a github.com repository, tree or SKILL.md blob URL.
    Without a `path` the answer is the list of skills found there."""

    source: Str1024
    path: Str1024 | None = None
    ref: Str255 | None = None
    slug: Str255 | None = None
    # Paths relative to the skill directory: an exact file, or a directory
    # prefix ending in `/`.
    exclude: list[Str1024] | None = Field(default=None, max_length=256)

    @field_validator("slug")
    @classmethod
    def _validate_slug(cls, value: str | None) -> str | None:
        if not value:
            return None
        if not SLUG_FORMAT.fullmatch(value):
            raise ValueError(
                "slug must match ^[a-z0-9]+(-[a-z0-9]+)*$ "
                "(lowercase, hyphens, no spaces)"
            )
        return value


class SkillImportCandidate(UTCModel):
    # `.` for a skill at the repository root.
    path: str
    # Null past the first candidates (only those are read), and for a
    # SKILL.md that could not be read, which `warning` then explains.
    name: str | None
    description: str | None
    files: int
    bytes: int
    warning: str | None = None


class SkillImportCandidates(UTCModel):
    commit: str
    candidates: list[SkillImportCandidate]
    candidates_total: int


class SkillImportExcludedFile(UTCModel):
    path: str
    size: int
    reason: Literal["over_file_limit", "excluded_by_caller"]
    role: Literal["icon", "content"]


class SkillImportLicense(UTCModel):
    declared: str | None
    files: list[str]
    repo_spdx: str | None


class SkillImportedSkill(UTCModel):
    slug: str
    name: str


class SkillImportReceipt(UTCModel):
    status: Literal["created", "new_version", "unchanged"]
    skill: SkillImportedSkill
    version: int
    commit: str
    tree_sha: str
    files: int
    bytes: int
    binary_files: int
    incomplete: bool
    excluded: list[SkillImportExcludedFile]
    license: SkillImportLicense
    warnings: list[str]
    # What the text mentions, for whoever reads the draft before publishing
    # it. Nothing was checked or fetched.
    outbound_urls: list[str]
    outbound_urls_total: int
    shell_commands: list[str]
    shell_commands_total: int
    diff_from_version: int | None


class ImportedSkillSourceRead(UTCModel):
    """Where an imported skill came from: what the import stored on the
    newest imported version, and that version's number."""

    source: str
    source_url: str
    # Null when the import followed the default branch.
    ref: str | None
    ref_kind: Literal["default_branch", "named_ref", "commit"]
    commit: str
    skill_path: str
    tree_sha: str
    license: SkillImportLicense
    imported_at: datetime
    incomplete: bool
    excluded: list[SkillImportExcludedFile]
    version: int


UpstreamGoneReason = Literal[
    "source_not_found_or_private", "source_ref_not_found", "skill_not_found_at_path"
]


class SkillUpstreamCheckActor(UTCModel):
    user_id: uuid.UUID
    user_name: str


class SkillUpstreamCheckImported(UTCModel):
    commit: str
    tree_sha: str
    version: int


class SkillUpstreamCheckUpstream(UTCModel):
    commit: str
    tree_sha: str


class SkillUpstreamCheckRead(UTCModel):
    """One comparison of an imported skill with its source, asked for by a
    person. Stored on the skill as it is answered, so every reader sees the
    same result."""

    result: Literal["up_to_date", "update_available", "source_gone"]
    checked_at: datetime
    checked_by: SkillUpstreamCheckActor
    # The newest imported version: what upstream was compared with.
    imported: SkillUpstreamCheckImported
    # Null when the source is gone.
    upstream: SkillUpstreamCheckUpstream | None
    gone_reason: UpstreamGoneReason | None
    # Where the skill may have moved to: only with `skill_not_found_at_path`.
    candidates: list[str]


class SkillImportSourceHighlight(UTCModel):
    path: str
    name: str
    description: str


class SkillImportSourceRead(UTCModel):
    """One suggested repository to import skills from. The texts are instance
    content, shown as they are."""

    id: str
    # What goes into an import request's `source`, and `ref` into its `ref`.
    source: str
    ref: str | None = None
    name: str
    publisher: str
    description: str
    url: str
    license_spdx: str | None = None
    tags: list[str] = Field(default_factory=list)
    # A hint, not a promise.
    skills_count: int | None = Field(default=None, ge=0)
    highlights: list[SkillImportSourceHighlight] = Field(default_factory=list)
    note: str | None = None


class SkillImportLimits(UTCModel):
    max_files: int
    max_bundle_bytes: int
    max_file_bytes: int


class SkillImportSourcesRead(UTCModel):
    import_enabled: bool
    limits: SkillImportLimits
    sources: list[SkillImportSourceRead]
