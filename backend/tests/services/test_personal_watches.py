# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import pytest

from app.core.auth import current_authentication_method
from app.exceptions import ResourceNotFoundError
from app.models.workspace import WorkspaceMember
from app.schemas.personal_briefing import BriefingQuery
from app.services.personal_briefing import PersonalBriefingService
from tests.services.test_personal_briefing import delivered_mention


async def test_two_readers_of_one_mention_only_tracking_owner_sees_watch(
    db_session, test_user, second_user, test_note
):
    test_note.content = "Choose one VM version for each firewall."
    owner_delivery = delivered_mention(test_user, test_note)
    peer_delivery = delivered_mention(second_user, test_note)
    db_session.add_all(
        [
            WorkspaceMember(
                workspace_id=test_note.workspace_id,
                user_id=second_user.id,
                role="admin",
            ),
            owner_delivery,
            peer_delivery,
        ]
    )
    await db_session.flush()
    token = current_authentication_method.set("session")
    try:
        window = BriefingQuery(start="2026-12-07T00:00:00Z", end="2026-12-08T00:00:00Z")
        for person in (test_user, second_user):
            result = await PersonalBriefingService(db_session).read(person, window)
            assert [mention.source.entity_id for mention in result.mentions.items] == [
                test_note.id
            ]

        from app.schemas.personal_watches import WatchCreate
        from app.services.personal_watches import PersonalWatchService

        service = PersonalWatchService(db_session)
        source = await service.source(test_user, owner_delivery.id)
        watch = await service.create(
            test_user,
            WatchCreate(
                notification_id=owner_delivery.id,
                source_revision=source.source_revision,
                selection="Choose one VM version",
                label="Pick the pilot versions",
            ),
        )
        assert [item.id for item in (await service.list(test_user)).items] == [watch.id]
        assert (
            await service.get(test_user, watch.id)
        ).label == "Pick the pilot versions"
        assert (await service.list(second_user)).items == []
        assert (await service.list(second_user)).total == 0
        with pytest.raises(ResourceNotFoundError):
            await service.get(second_user, watch.id)
        assert owner_delivery.read_at is None and peer_delivery.read_at is None
    finally:
        current_authentication_method.reset(token)
