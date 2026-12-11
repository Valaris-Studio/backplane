# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import hashlib
import json
from datetime import timedelta

from app.config import settings
from app.core.auth import current_authentication_method
from app.exceptions import (
    BoardFrozenError,
    ConflictError,
    ForbiddenError,
    ResourceNotFoundError,
    ValarisError,
    ValidationError,
)
from app.repositories.notifications.notification import NotificationRepository
from app.repositories.personal_briefing import PersonalSources
from app.repositories.shared_questions import SharedQuestionRepository
from app.schemas.shared_question import DecisionPage, DecisionPreview, DecisionRead
from app.services.briefing_cursor import ScopedCursor
from app.services.notes.selection_text import editor_selection_text
from app.services.notifications.channels import InAppChannel
from app.services.notifications.live_push import promote_staged
from app.services.personal_briefing import require_personal_connection
from app.utils import utcnow


class DecisionLimitReached(ValarisError):
    status_code = 429
    error_code = "decision_limit_reached"
    detail = "Request was not sent. Try later."


def is_human_session() -> bool:
    return current_authentication_method.get() in {
        "dev",
        "session",
        "trusted_proxy",
        "iap",
    }


def require_human():
    require_personal_connection()
    if not is_human_session():
        raise ForbiddenError("Human confirmation is required")


def decision_for_viewer(row, viewer_id) -> DecisionRead:
    decision = DecisionRead.model_validate(row)
    decision.can_resolve = (
        is_human_session()
        and decision.sender_id == viewer_id
        and decision.outcome is None
        and not decision.board_frozen
    )
    return decision


class SharedQuestionService:
    def __init__(self, db, ctx, board):
        self.db = db
        self.ctx = ctx
        self.board = board
        self.repo = SharedQuestionRepository(db)
        self.actor = ctx.user.id

    def sources(self):
        return PersonalSources(self.actor, self.ctx.workspace.slug)

    async def source_revision(self, data, *, sending):
        workspace = self.ctx.workspace.id
        people = [self.actor, data.responder_id] if sending else [self.actor]
        roles = await self.repo.roles(workspace, people)
        if any(person not in roles for person in people):
            raise ResourceNotFoundError()
        if sending and (
            roles[self.actor] == "viewer" or data.responder_id == self.actor
        ):
            raise ForbiddenError()
        if self.board is not None:
            frozen = await self.repo.board_frozen(workspace, self.board)
            if frozen is None:
                raise ResourceNotFoundError()
            if frozen:
                raise BoardFrozenError()
        elif data.source_type != "note":
            raise ResourceNotFoundError()
        row = await self.repo.source(
            workspace, self.board, data.source_type, data.source_id
        )
        if row is None:
            raise ResourceNotFoundError()
        version = (
            row.title,
            str(row.updated_at),
            row.description if data.source_type == "card" else row.content,
        )
        return row, hashlib.sha256(json.dumps(version).encode()).hexdigest()

    async def prepare(self, data):
        require_human()
        if not data.question.strip():
            raise ValidationError("A question is required")
        source, revision = await self.source_revision(data, sending=True)
        anchor = " ".join((data.selection or data.question).split())
        if data.selection is not None:
            body = source.description if data.source_type == "card" else source.content
            if (
                not anchor
                or editor_selection_text(body).count(anchor) <= data.occurrence
            ):
                raise ConflictError("Select the ask again in the saved source")
        elif data.occurrence:
            raise ValidationError("An occurrence requires selected text")
        anchor_key = hashlib.sha256(
            json.dumps([anchor, data.occurrence]).encode()
        ).hexdigest()
        now = utcnow()
        preview = await self.repo.prepare(
            now,
            **data.model_dump(exclude={"selection", "occurrence"}),
            anchor_key=anchor_key,
            sender_id=self.actor,
            workspace_id=self.ctx.workspace.id,
            board_id=self.board,
            source_revision=revision,
            expires_at=now + timedelta(minutes=15),
        )
        return DecisionPreview.model_validate(preview).model_copy(
            update={
                "source_title": source.title,
                "selection": data.selection,
                "occurrence": data.occurrence,
            }
        )

    async def read(self, question_id):
        require_personal_connection()
        row = await self.repo.get(self.sources(), self.board, question_id)
        if row is None:
            raise ResourceNotFoundError()
        return decision_for_viewer(row, self.actor)

    async def cancel(self, preview_id):
        require_human()
        await self.repo.cancel(
            self.actor, self.ctx.workspace.id, self.board, preview_id
        )

    async def confirm(self, preview_id):
        require_human()
        preview = await self.repo.lock_for_confirmation(
            self.actor, self.ctx.workspace.id, self.board, preview_id
        )
        if preview is None:
            raise ResourceNotFoundError()
        _, revision = await self.source_revision(preview, sending=True)
        if preview.sent_at or preview.duplicate_of:
            return await self.read(preview.duplicate_of or preview.id)
        now = utcnow()
        if preview.expires_at <= now or preview.source_revision != revision:
            raise ConflictError("Review this request again")
        other = await self.repo.pending_duplicate(preview)
        if other:
            if other.question != preview.question:
                raise ConflictError("An open question already covers this selection")
            await self.repo.record_duplicate(preview, other.id)
            return await self.read(other.id)
        total, pair = await self.repo.counts(preview, now - timedelta(hours=24))
        if (
            total >= settings.DECISION_RECIPIENT_LIMIT
            or pair >= settings.DECISION_PAIR_LIMIT
        ):
            raise DecisionLimitReached()
        await self.repo.record_delivery(preview, now)
        notification = await NotificationRepository(self.db).create(
            recipient_user_id=preview.responder_id,
            workspace_id=preview.workspace_id,
            board_id=preview.board_id,
            category="decision_requested",
            actor_id=self.actor,
            entity_type="shared_question",
            entity_id=preview.id,
            dedupe_key=f"decision:{preview.id}",
            params={},
            link={
                "kind": "decision",
                "workspace_slug": self.ctx.workspace.slug,
                **(
                    {"board_id": str(self.board)}
                    if self.board is not None
                    else {"source_scope": "workspace"}
                ),
                "question_id": str(preview.id),
            },
        )
        await InAppChannel().deliver(notification, preview.responder_id, self.db)
        promote_staged(self.db)
        return await self.read(preview.id)

    async def list(self, limit, source_id=None, source_type=None, cursor=None):
        require_personal_connection()
        continuation = ScopedCursor(
            [
                "source-requests-v1",
                str(self.actor),
                str(self.ctx.workspace.id),
                str(self.board) if self.board else None,
                source_type,
                str(source_id) if source_id else None,
            ]
        )
        position = continuation.decode(cursor) if cursor else None
        rows = await self.repo.list(
            self.sources(), self.board, limit, source_id, source_type, position
        )
        page = DecisionPage(
            items=[decision_for_viewer(row, self.actor) for row in rows[:limit]]
        )
        if len(rows) > limit:
            last = rows[limit - 1]
            page.next_cursor = continuation.encode(last.sent_at, last.id)
        return page

    async def record_outcome(self, question_id, outcome, text):
        require_human()
        question = await self.repo.lock_for_outcome(
            self.sources(), self.board, question_id, by_requester=outcome == "resolved"
        )
        if question is None:
            raise ResourceNotFoundError()
        await self.source_revision(question, sending=False)
        if question.outcome:
            if (question.outcome, question.answer) != (outcome, text):
                raise ConflictError("Question already resolved")
        else:
            await self.repo.record_response(question, outcome, text, utcnow())
        return await self.read(question.id)
