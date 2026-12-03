# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import logging
import uuid
from datetime import datetime
from typing import Literal

from pydantic import (
    Field,
    StrictBool,
    ValidationInfo,
    ValidatorFunctionWrapHandler,
    field_validator,
    model_validator,
)
from pydantic import ValidationError as PydanticValidationError

from app.core.json_response import UTCModel
from app.schemas.bounded import Str255, Str1024
from app.schemas.skills.skill_import import (
    ImportedSkillSourceRead,
    SkillUpstreamCheckRead,
)
from app.utils import SLUG_FORMAT

logger = logging.getLogger(__name__)

FILE_BYTES_FORMS = ("content", "content_base64", "sha256")


class SkillFileBytes(UTCModel):
    """One file of a write, its bytes given in exactly one form: `content`
    (text), `content_base64` (any bytes), or `sha256` with `binary: true`, a
    reference to a binary file this workspace already holds."""

    path: Str1024
    content: str | None = None
    content_base64: str | None = None
    sha256: str | None = Field(default=None, pattern=r"^[0-9a-f]{64}$")
    binary: StrictBool = False

    @model_validator(mode="after")
    def _exactly_one_form(self):
        sent_forms = [
            form for form in FILE_BYTES_FORMS if getattr(self, form) is not None
        ]
        if len(sent_forms) != 1:
            raise ValueError(
                "a file carries exactly one of content, content_base64 or sha256"
            )
        if self.sha256 is not None and not self.binary:
            raise ValueError("a sha256 reference requires binary: true")
        return self


class SkillFile(SkillFileBytes):
    executable: StrictBool = False


class SkillFileRead(UTCModel):
    path: str
    # Null for a binary file.
    content: str | None
    # A binary file's bytes, only when the read asked for them.
    content_base64: str | None = None
    # Lowercase hex over the file's bytes (the UTF-8 bytes of `content` for
    # text), which is also what `size` counts: line endings and a byte order
    # mark are part of both.
    sha256: str
    size: int
    binary: bool
    executable: bool


class SkillCreate(UTCModel):
    slug: Str255
    files: list[SkillFile]
    reason: Str1024 | None = None
    base_version: int | None = Field(default=None, ge=1)

    @field_validator("slug")
    @classmethod
    def _validate_slug(cls, value: str) -> str:
        # The slug IS the skill's URL segment — an unvalidated one (e.g. "a/b")
        # creates a skill that no GET path can ever resolve.
        # `match` would let a trailing newline through: `$` stops before one.
        if not SLUG_FORMAT.fullmatch(value):
            raise ValueError(
                "slug must match ^[a-z0-9]+(-[a-z0-9]+)*$ "
                "(lowercase, hyphens, no spaces)"
            )
        return value


class SkillVersionCreate(UTCModel):
    files: list[SkillFile]
    reason: Str1024 | None = None
    base_version: int | None = Field(default=None, ge=1)


class SkillChangeReason(UTCModel):
    reason: Str1024 | None = None


class SkillProposalCreate(SkillCreate):
    board_id: uuid.UUID | None = None


class SkillProposalRead(UTCModel):
    approval_id: uuid.UUID
    skill_slug: str
    version: int
    status: str
    warnings: list[str]


class SkillSaveFile(SkillFileBytes):
    # Omitted says nothing about the flag: a replaced file keeps the one its
    # base version had.
    executable: StrictBool | None = None


class SkillSave(UTCModel):
    """A change set on top of `base_version`: `files` replace or add by path,
    `delete_paths` remove. For a skill with nothing published yet, `files` is
    the whole bundle."""

    files: list[SkillSaveFile]
    delete_paths: list[Str1024] = Field(default_factory=list)
    base_version: int | None = Field(default=None, ge=1)
    reason: Str1024 | None = None
    board_id: uuid.UUID | None = None


# A stored `proposed` reads as `pending_review`, the word a save answers with.
SkillVersionWireStatus = Literal["draft", "pending_review", "published", "rejected"]


class SkillSaveRead(UTCModel):
    status: Literal["published", "pending_review", "unchanged"]
    skill_slug: str
    version: int
    approval_id: uuid.UUID | None
    warnings: list[str]


class SkillActorRead(UTCModel):
    user_id: uuid.UUID | None = None
    user_name: str | None = None
    agent_id: uuid.UUID | None = None
    agent_name: str | None = None
    credential_id: uuid.UUID | None = None
    authentication_method: str | None = None


class SkillProvenanceRead(SkillActorRead):
    restored_from_version: int | None = None


class SkillVersionRead(UTCModel):
    """Version metadata; file contents ride version detail and diff responses."""

    id: uuid.UUID
    version: int
    status: str
    content_hash: str
    created_at: datetime
    created_by_user_id: uuid.UUID | None = None
    created_by_agent_id: uuid.UUID | None = None
    approval_id: uuid.UUID | None = None
    base_version: int | None = None
    reason: str | None = None
    provenance: SkillProvenanceRead | None = None
    source_board_id: uuid.UUID | None = None
    source_card_id: uuid.UUID | None = None
    source_execution_id: uuid.UUID | None = None
    delegation_id: uuid.UUID | None = None
    # Tool names this version's prose references outside its declared
    # `toolsets` — a warning, never a rejection. [] when nothing is declared.
    # Null in listings (skill detail, version history): the answer is in the
    # version's prose, and a listing does not load file bodies.
    lint_warnings: list[str] | None

    model_config = {"from_attributes": True, "populate_by_name": True}


class SkillVersionCreatedRead(SkillVersionRead):
    # What the accepted bundle carries outside the Agent Skills specification.
    # Reported once on the write, never stored.
    warnings: list[str]


class SkillVersionDetailRead(SkillVersionRead):
    files: list[SkillFileRead]
    # This version's own `toolsets:` declaration (the hand it plays in).
    toolsets: list[str]


class SkillVersionPageRead(UTCModel):
    items: list[SkillVersionRead]
    next_before_version: int | None


class SkillFileDiffRead(UTCModel):
    path: str
    change: Literal["added", "modified", "deleted"]
    before: str | None
    after: str | None
    # Null on the side where the file does not exist.
    before_executable: bool | None
    after_executable: bool | None


class SkillBinaryFileDiffRead(SkillFileDiffRead):
    """A change with a binary file on either side: there is no text to
    compare, so `before` and `after` are null and the digests and sizes tell
    what changed."""

    binary: Literal[True]
    # Null on the side where the file does not exist.
    before_sha256: str | None
    after_sha256: str | None
    before_size: int | None
    after_size: int | None


class SkillDiffRead(UTCModel):
    from_version: int
    to_version: int
    files: list[SkillBinaryFileDiffRead | SkillFileDiffRead]


class SkillAuditEventRead(UTCModel):
    id: uuid.UUID
    skill_id: uuid.UUID
    version: int | None
    event_type: str
    actor: SkillActorRead | None
    reason: str | None
    details: dict | None
    created_at: datetime

    model_config = {"from_attributes": True}


class SkillAuditPageRead(UTCModel):
    items: list[SkillAuditEventRead]
    next_before_id: uuid.UUID | None


class SkillRead(UTCModel):
    id: uuid.UUID
    slug: str
    name: str
    description: str
    latest_published_version: int | None
    origin: str | None
    archived_at: datetime | None
    created_at: datetime
    updated_at: datetime
    versions: list[SkillVersionRead]
    # Derived from the resolving version (latest published, else newest):
    # the declared hand and the prose that strays outside it.
    toolsets: list[str]
    lint_warnings: list[str]
    # Null for a skill that was never imported.
    source: ImportedSkillSourceRead | None
    # The stored result of the last upstream check, null until one ran.
    upstream_check: SkillUpstreamCheckRead | None

    model_config = {"from_attributes": True, "populate_by_name": True}

    @field_validator("upstream_check", mode="wrap")
    @classmethod
    def stored_check_this_release_cannot_read_is_null(
        cls, value, handler: ValidatorFunctionWrapHandler, info: ValidationInfo
    ) -> SkillUpstreamCheckRead | None:
        """A check stored in a shape this release no longer reads is shown as
        never run, never as a skill that fails to load."""
        try:
            return handler(value)
        except PydanticValidationError as refusal:
            logger.warning(
                "skill_stored_upstream_check_unreadable skill=%s errors=%s",
                info.data.get("slug"),
                refusal.errors(include_url=False, include_input=False),
            )
            return None


class SkillCreatedRead(SkillRead):
    warnings: list[str]


class SkillListItem(UTCModel):
    id: uuid.UUID
    slug: str
    name: str
    description: str
    latest_published_version: int | None
    origin: str | None
    archived_at: datetime | None
    updated_at: datetime
    toolsets: list[str]
    # The newest version's status; null for a skill left without versions.
    latest_version_status: SkillVersionWireStatus | None
    # A version is waiting for a decision, whether or not it is the newest.
    has_pending_proposal: bool

    model_config = {"from_attributes": True, "populate_by_name": True}


class SkillCatalogEntryRead(UTCModel):
    catalog_id: str
    catalog_version: int
    name: str
    description: str
    toolsets: list[str]

    model_config = {"from_attributes": True, "populate_by_name": True}


class BoardSkillBindingPut(UTCModel):
    """Binding update where BOTH fields are tri-state on the wire: an
    OMITTED field leaves the stored value unchanged (a pin-only PUT must not
    re-enable a disabled skill, and an enabled-only PUT must not unpin),
    while `pinned_version: null` EXPLICITLY unpins back to tracking the
    latest published version. Distinguished via `model_fields_set`; the
    `enabled` default applies only when the PUT creates the binding."""

    enabled: bool = True
    pinned_version: int | None = None


class BoardSkillBindingRead(UTCModel):
    board_id: uuid.UUID
    skill_id: uuid.UUID
    enabled: bool
    pinned_version: int | None
    role: str | None
    bound_at: datetime

    model_config = {"from_attributes": True, "populate_by_name": True}


class BoardSkillBindingRow(UTCModel):
    """One RAW binding row — every skill an operator bound to the board,
    enabled or not, resolving or not.

    Distinct from `EffectiveSkillRead`: that answers "what would a runner
    materialize", this answers "what did an operator configure", so the
    board-settings dialog can render a disabled or unresolvable binding
    truthfully instead of as no binding at all. `resolved_version` is what the
    effective set WOULD use — null when the skill has nothing published and
    nothing pinned."""

    skill_id: uuid.UUID
    slug: str
    name: str
    enabled: bool
    pinned_version: int | None
    role: str | None
    resolved_version: int | None
    # The resolved version's declared hand ([] when nothing resolves) and the
    # toolsets the board's loop grant cannot cover — the drift banner path.
    toolsets: list[str]
    uncovered_toolsets: list[str]


class EffectiveSkillRead(UTCModel):
    """One entry of a board's effective set: what a runner would materialize."""

    skill_id: uuid.UUID
    slug: str
    name: str
    description: str
    version: int
    content_hash: str
    enabled: bool
    pinned_version: int | None
    role: str | None
    toolsets: list[str]
    # Declared toolsets whose tools the board's loop grant (`loop_config.tools`)
    # does not fully contain; an empty/absent grant is the whole surface.
    uncovered_toolsets: list[str]
