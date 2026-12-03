# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The suggested repositories to import skills from.

The list belongs to the instance, not to a workspace. The defaults are CODE,
like the starter catalog; a self-hoster replaces all of them with the JSON
file `SKILLS_IMPORT_SOURCES_FILE` names, `{"sources": [...]}` with each entry
shaped as `SkillImportSourceRead`. An empty list is a valid choice.
"""

import logging
from pathlib import Path

from pydantic import ValidationError as SchemaValidationError

from app.config import settings
from app.core.json_response import UTCModel
from app.exceptions import ServiceUnavailableError, ValarisError
from app.schemas.skills.skill_import import (
    SkillImportLimits,
    SkillImportSourceHighlight,
    SkillImportSourceRead,
    SkillImportSourcesRead,
)
from app.services.skills.import_service import parse_import_source
from app.services.skills.skill_service import (
    MAX_BUNDLE_BYTES,
    MAX_FILE_BYTES,
    MAX_FILES,
)

logger = logging.getLogger(__name__)

SOURCES_FILE_SETTING = "SKILLS_IMPORT_SOURCES_FILE"
MAX_SOURCES_FILE_BYTES = 256 * 1024
# The frontend renders an entry's `url` as a link.
SOURCE_URL_PREFIX = "https://github.com/"
SOURCES_MISCONFIGURED_ERROR_CODE = "import_sources_misconfigured"

# `skills_count` is left null on purpose: a figure typed here goes stale with
# the next upstream commit.
DEFAULT_IMPORT_SOURCES: tuple[SkillImportSourceRead, ...] = (
    SkillImportSourceRead(
        id="anthropics-skills",
        source="anthropics/skills",
        name="Anthropic Skills",
        publisher="Anthropic",
        description=(
            "Anthropic's example skills, including document, spreadsheet, "
            "slide and PDF handling."
        ),
        url="https://github.com/anthropics/skills",
        tags=["documents", "office"],
        highlights=[
            SkillImportSourceHighlight(
                path="skills/docx",
                name="docx",
                description="Create, read and edit Word documents.",
            ),
            SkillImportSourceHighlight(
                path="skills/pdf",
                name="pdf",
                description="Read, fill, merge and create PDF files.",
            ),
            SkillImportSourceHighlight(
                path="skills/pptx",
                name="pptx",
                description="Create, read and edit PowerPoint presentations.",
            ),
            SkillImportSourceHighlight(
                path="skills/xlsx",
                name="xlsx",
                description="Create, read and edit Excel spreadsheets.",
            ),
        ],
    ),
    SkillImportSourceRead(
        id="openai-skills",
        source="openai/skills",
        name="OpenAI Skills",
        publisher="OpenAI",
        description="OpenAI's curated skills for Codex.",
        url="https://github.com/openai/skills",
        tags=["codex"],
        note="Marked as deprecated by its maintainer and no longer updated.",
    ),
    SkillImportSourceRead(
        id="google-skills",
        source="google/skills",
        name="Google Skills",
        publisher="Google",
        description=(
            "Skills from Google for Google Cloud, Ads, Analytics and related "
            "products."
        ),
        url="https://github.com/google/skills",
        tags=["google-cloud", "ads", "analytics"],
    ),
    SkillImportSourceRead(
        id="microsoft-skills",
        source="microsoft/skills",
        name="Microsoft Skills",
        publisher="Microsoft",
        description=(
            "Skills from Microsoft for Azure services and SDKs in several "
            "languages."
        ),
        url="https://github.com/microsoft/skills",
        tags=["azure", "sdk"],
    ),
    SkillImportSourceRead(
        id="huggingface-skills",
        source="huggingface/skills",
        name="Hugging Face Skills",
        publisher="Hugging Face",
        description=(
            "Skills from Hugging Face for models, datasets, training and the Hub."
        ),
        url="https://github.com/huggingface/skills",
        tags=["models", "datasets", "training"],
    ),
    SkillImportSourceRead(
        id="cloudflare-skills",
        source="cloudflare/skills",
        name="Cloudflare Skills",
        publisher="Cloudflare",
        description=(
            "Skills from Cloudflare for Workers, the Agents SDK and related "
            "services."
        ),
        url="https://github.com/cloudflare/skills",
        tags=["workers", "agents"],
    ),
    SkillImportSourceRead(
        id="obra-superpowers",
        source="obra/superpowers",
        name="Superpowers",
        publisher="Jesse Vincent (community)",
        description=(
            "Community skills for a software development workflow: planning, "
            "debugging, test-driven development and review."
        ),
        url="https://github.com/obra/superpowers",
        tags=["workflow", "planning", "debugging", "tdd", "review"],
        note=(
            "Maintained by an individual. These skills assume the Superpowers "
            "plugin's hooks, so a single imported skill may be partial."
        ),
    ),
)


class _SourcesFile(UTCModel):
    sources: list[SkillImportSourceRead]


def _sources_from_file(sources_file: Path) -> list[SkillImportSourceRead]:
    """Deliberately not answered with the defaults when the file cannot be
    used: that would show sources a self-hoster removed."""
    try:
        return _valid_sources(_capped_read(sources_file))
    except (OSError, ValueError, SchemaValidationError, ValarisError) as problem:
        # The cause and the path are the operator's to read here; the answer
        # carries neither.
        logger.warning(
            "skill_import_sources_misconfigured setting=%s file=%s problem=%s",
            SOURCES_FILE_SETTING,
            sources_file,
            problem,
        )
        raise ServiceUnavailableError(
            "The suggested import sources are misconfigured on this server",
            error_code=SOURCES_MISCONFIGURED_ERROR_CODE,
        ) from None


def _capped_read(sources_file: Path) -> bytes:
    with sources_file.open("rb") as file:
        content = file.read(MAX_SOURCES_FILE_BYTES + 1)
    if len(content) > MAX_SOURCES_FILE_BYTES:
        raise ValueError(f"the file is over {MAX_SOURCES_FILE_BYTES} bytes")
    return content


def _valid_sources(content: bytes) -> list[SkillImportSourceRead]:
    # Pydantic's own parser, not `json.loads`: it refuses deep nesting and a
    # lone surrogate as invalid JSON, where `json.loads` raises RecursionError
    # or lets the surrogate through to fail when the answer is written.
    sources = _SourcesFile.model_validate_json(content).sources
    for entry in sources:
        parse_import_source(entry.source, None, entry.ref)
        if not entry.url.startswith(SOURCE_URL_PREFIX):
            raise ValueError(
                f"the url of source {entry.id} does not start with {SOURCE_URL_PREFIX}"
            )
    ids = [entry.id for entry in sources]
    if len(set(ids)) != len(ids):
        raise ValueError("a source id is repeated")
    return sources


def read_import_sources() -> SkillImportSourcesRead:
    """Read on every request: the file is small, and an operator's edit
    shows without a restart."""
    import_enabled = settings.SKILLS_IMPORT_ENABLED
    if not import_enabled:
        sources = []
    elif settings.SKILLS_IMPORT_SOURCES_FILE:
        sources = _sources_from_file(Path(settings.SKILLS_IMPORT_SOURCES_FILE))
    else:
        sources = list(DEFAULT_IMPORT_SOURCES)
    return SkillImportSourcesRead(
        import_enabled=import_enabled,
        limits=SkillImportLimits(
            max_files=MAX_FILES,
            max_bundle_bytes=MAX_BUNDLE_BYTES,
            max_file_bytes=MAX_FILE_BYTES,
        ),
        sources=sources,
    )
