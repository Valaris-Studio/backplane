# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKF: an import whose stored draft is discarded while GitHub is being read.

`prepare` finds the skill this workspace imported from the origin, GitHub then
says it is unchanged, and by the time the import lands the draft is gone and
the skill is emptied. There is no stored import left to answer with: 409
`import_draft_discarded`, never a 500, and nothing written.
"""

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.exceptions import ConflictError
from app.models.workspace import Workspace
from app.schemas.skills.skill_import import SkillImportRequest
from app.services.skills.import_service import SkillImportService, UpstreamUnchanged

from tests.routers.skills.skf_support import discard
from tests.routers.skills.skx6_security_support import (  # noqa: F401  (fixtures)
    fresh_import_budget,
)
from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    STANDARD_PATH,
    STANDARD_SLUG,
    STANDARD_SOURCE,
    Credential,
    FakeRepo,
    github,
    import_client,
    import_standard,
    owner,
    people,
    standard_repo,
    written_rows,
)

IMPORT_DRAFT_DISCARDED_ERROR_CODE = "import_draft_discarded"


async def test_land_unchanged_import_whose_draft_was_discarded_meanwhile_is_409(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    test_workspace: Workspace,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    imports = SkillImportService(db_session)
    prepared = await imports.prepare(
        test_workspace.id,
        owner.user.id,
        SkillImportRequest(source=STANDARD_SOURCE, path=STANDARD_PATH),
    )
    assert prepared.stored_slug == STANDARD_SLUG
    discarded = await discard(import_client, owner, STANDARD_SLUG, 1)
    assert discarded.status_code == 204, discarded.text[:1000]
    before = await written_rows(db_session)

    with pytest.raises(ConflictError) as refusal:
        await imports.land(
            test_workspace.id, owner.user.id, prepared, UpstreamUnchanged()
        )

    assert refusal.value.error_code == IMPORT_DRAFT_DISCARDED_ERROR_CODE
    assert await written_rows(db_session) == before
