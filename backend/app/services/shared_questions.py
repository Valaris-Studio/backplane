# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import hashlib
import json
import unicodedata
from dataclasses import dataclass
from datetime import timedelta
from urllib.parse import urlencode
from uuid import UUID

from app.config import settings
from app.core.auth import (
    current_api_key_id,
    current_api_key_name,
    current_authentication_method,
)
from app.exceptions import (
    BoardFrozenError,
    ConflictError,
    ForbiddenError,
    ResourceNotFoundError,
    ValarisError,
    ValidationError,
)
from app.models.shared_question import AGENT_ORIGIN, SharedQuestion
from app.repositories.notifications.notification import NotificationRepository
from app.repositories.personal_briefing import PersonalSources
from app.repositories.shared_questions import SharedQuestionRepository
from app.schemas.shared_question import (
    DecisionPage,
    DecisionPreview,
    DecisionRead,
    DecisionReceipt,
    DecisionSend,
)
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


@dataclass(frozen=True)
class AgentChannel:
    """What a person's agent sent through, as activity names it."""

    label: str | None
    api_key_id: UUID | None = None
    mcp_grant_id: UUID | None = None
    # A personal key reads its workspace's members anyway. A remote connection
    # is told a member's email only when nothing else tells two of them apart.
    reads_member_emails: bool = False


def personal_agent_channel() -> AgentChannel:
    """A personal API key. Someone signed in to the app reviews and confirms
    instead: a direct send must never stand for a click nobody made."""
    require_personal_connection()
    if current_authentication_method.get() != "api_key":
        raise ForbiddenError(
            "Review and confirm this request in Backplane.",
            error_code="decision_review_required",
        )
    return AgentChannel(
        label=current_api_key_name.get(),
        api_key_id=current_api_key_id.get(),
        reads_member_emails=True,
    )


def decision_url(workspace_slug: str, board_id, question_id) -> str:
    """Where the app opens this request, as its own links to it are built."""
    where = (
        {"board": str(board_id)}
        if board_id is not None
        else {"source_scope": "workspace"}
    )
    query = urlencode(
        {
            "workspace": workspace_slug,
            **where,
            "question": str(question_id),
            "scope": workspace_slug,
        }
    )
    return f"{settings.FRONTEND_URL.rstrip('/')}/-/resolution-center?{query}"


def _folded(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text)
    return "".join(
        char for char in decomposed if not unicodedata.combining(char)
    ).casefold()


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
    def __init__(self, db, ctx, board, *, sources=None):
        """`sources` narrows what the caller may read to less than the person
        can: a remote connection's boards. Default: everything they can."""
        self.db = db
        self.ctx = ctx
        self.board = board
        self.repo = SharedQuestionRepository(db)
        self.actor = ctx.user.id
        self._sources = sources

    def sources(self):
        return self._sources or PersonalSources(self.actor, self.ctx.workspace.slug)

    async def source_revision(self, data, *, sending, own_agent=False):
        workspace = self.ctx.workspace.id
        people = [self.actor, data.responder_id] if sending else [self.actor]
        roles = await self.repo.roles(workspace, people)
        if any(person not in roles for person in people):
            raise ResourceNotFoundError()
        # Between people nobody asks themselves. A person's own agent may ask
        # them: that request is marked as the agent's, never as their click.
        if sending and (
            roles[self.actor] == "viewer"
            or (data.responder_id == self.actor and not own_agent)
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
        return await self.read_visible(question_id)

    async def read_visible(self, question_id):
        """For a caller already established as this person or their agent."""
        row = await self.repo.get(self.sources(), self.board, question_id)
        if row is None:
            raise ResourceNotFoundError()
        return decision_for_viewer(row, self.actor)

    async def resolve_responder(self, reference: str, *, with_emails: bool) -> UUID:
        """The one member a user id, an email or a name points at. Names match
        whole words, without case or accents, so a partial word never picks
        someone by accident."""
        members = await self.repo.members(self.ctx.workspace.id)
        wanted = " ".join(reference.split())
        try:
            user_id = UUID(wanted)
        except ValueError:
            user_id = None
        if user_id is not None:
            matches = [member for member in members if member.id == user_id]
        elif "@" in wanted:
            matches = [
                member
                for member in members
                if member.email.casefold() == wanted.casefold()
            ]
        else:
            words = _folded(wanted).split()
            matches = [
                member
                for member in members
                if words and set(words) <= set(_folded(member.name).split())
            ]
        if len(matches) == 1:
            return matches[0].id
        if not matches:
            raise ValidationError(
                "No member of this workspace matches that responder. Send "
                "their user id, their email or their full name.",
                error_code="decision_responder_not_found",
            )
        names = [_folded(" ".join(member.name.split())) for member in matches]
        raise ConflictError(
            "More than one member of this workspace matches that responder. "
            "Nothing was sent: ask which person is meant, then send their "
            "user_id or email.",
            error_code="decision_responder_ambiguous",
            error_params={
                "candidates": [
                    {
                        "user_id": str(member.id),
                        "name": member.name,
                        **(
                            {"email": member.email}
                            if with_emails or names.count(name) > 1
                            else {}
                        ),
                    }
                    for member, name in zip(matches, names, strict=True)
                ]
            },
        )

    async def send_with_personal_key(
        self, data: DecisionSend
    ) -> tuple[DecisionReceipt, bool]:
        request, sent = await self.send_from_agent(data, personal_agent_channel())
        return (
            DecisionReceipt(
                **request.model_dump(exclude={"source_scope"}),
                url=decision_url(request.workspace, request.board_id, request.id),
                delivery="sent" if sent else "already_sent",
            ),
            sent,
        )

    async def send_from_agent(
        self, data: DecisionSend, via: AgentChannel
    ) -> tuple[DecisionRead, bool]:
        """(request, sent). False when the request was already there, sent by
        this agent's earlier try or open from before: nothing is charged or
        delivered a second time."""
        if not data.question.strip():
            raise ValidationError("A question is required")
        retry_key = data.client_request_id
        fingerprint = self._send_fingerprint(data)
        # Before anything that may have changed since the first try: a new
        # namesake or a frozen board must not turn a retry into a refusal.
        if retry_key is not None and (
            earlier := await self._earlier_send(retry_key, fingerprint)
        ):
            return earlier, False
        responder = await self.resolve_responder(
            data.responder, with_emails=via.reads_member_emails
        )
        # Serialize by recipient before reading what a concurrent send could add.
        await self.repo.lock_recipient(responder)
        if retry_key is not None and (
            earlier := await self._earlier_send(retry_key, fingerprint)
        ):
            return earlier, False
        now = utcnow()
        anchor = " ".join(data.question.split())
        request = SharedQuestion(
            sender_id=self.actor,
            responder_id=responder,
            workspace_id=self.ctx.workspace.id,
            board_id=self.board,
            source_type=data.source_type,
            source_id=data.source_id,
            question=data.question,
            anchor_key=hashlib.sha256(json.dumps([anchor, 0]).encode()).hexdigest(),
            expires_at=now,
            origin=AGENT_ORIGIN,
            requested_via=via.label,
            via_api_key_id=via.api_key_id,
            via_mcp_grant_id=via.mcp_grant_id,
        )
        _, request.source_revision = await self.source_revision(
            request, sending=True, own_agent=True
        )
        open_already = await self.repo.pending_duplicate(request)
        if open_already is None:
            await self._charge(request, now)
            await self.repo.add_request(request)
        elif " ".join(open_already.question.split()) != anchor:
            # A person anchored another question on this very passage: the
            # agent's own question must not pass for theirs.
            raise ConflictError("An open question already covers this selection")
        answered_with = open_already or request
        # The key stands for whichever request answered it, so it still finds
        # that request once it is closed.
        if retry_key is not None and not await self.repo.bind_send_receipt(
            self.actor, retry_key, answered_with.id, fingerprint
        ):
            raise _request_id_reused()
        if open_already is None:
            await self._deliver(request, now)
        return await self.read_visible(answered_with.id), open_already is None

    def _send_fingerprint(self, data: DecisionSend) -> str:
        """What an agent asked, of whom and about what, exactly as it sent it:
        a retry key stands for one such send."""
        return hashlib.sha256(
            json.dumps(
                [
                    str(self.ctx.workspace.id),
                    str(self.board) if self.board is not None else None,
                    data.source_type,
                    str(data.source_id),
                    _folded(" ".join(data.responder.split())),
                    data.question,
                ]
            ).encode()
        ).hexdigest()

    async def _earlier_send(self, retry_key, fingerprint):
        receipt = await self.repo.send_receipt(self.actor, retry_key)
        if receipt is None:
            return None
        if receipt.fingerprint != fingerprint:
            raise _request_id_reused()
        return await self.read_visible(receipt.question_id)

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
        await self._charge(preview, now)
        await self._deliver(preview, now)
        return await self.read(preview.id)

    async def _charge(self, question, now):
        total, pair = await self.repo.counts(question, now - timedelta(hours=24))
        if (
            total >= settings.DECISION_RECIPIENT_LIMIT
            or pair >= settings.DECISION_PAIR_LIMIT
        ):
            raise DecisionLimitReached()

    async def _deliver(self, question, now):
        await self.repo.record_delivery(question, now)
        by_agent = question.origin == AGENT_ORIGIN
        notification = await NotificationRepository(self.db).create(
            recipient_user_id=question.responder_id,
            workspace_id=question.workspace_id,
            board_id=question.board_id,
            category="decision_requested",
            actor_id=self.actor,
            entity_type="shared_question",
            entity_id=question.id,
            dedupe_key=f"decision:{question.id}",
            params=(
                {"origin": AGENT_ORIGIN, "via": question.requested_via or ""}
                if by_agent
                else {}
            ),
            link={
                "kind": "decision",
                "workspace_slug": self.ctx.workspace.slug,
                **(
                    {"board_id": str(self.board)}
                    if self.board is not None
                    else {"source_scope": "workspace"}
                ),
                "question_id": str(question.id),
            },
        )
        await InAppChannel().deliver(notification, question.responder_id, self.db)
        promote_staged(self.db)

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


def _request_id_reused() -> ConflictError:
    return ConflictError(
        "This client_request_id was already used for a different decision "
        "request. Use a new client_request_id for a new request.",
        error_code="client_request_conflict",
    )
