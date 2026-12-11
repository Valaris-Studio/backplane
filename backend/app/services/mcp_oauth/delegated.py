# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""What a remote MCP grant does, through the services everyone else uses.

Every method starts from the grant as it stands right now, in the one granted
workspace the call names: that workspace's boards, the scopes the person's
role there still allows. A board, card or note outside that, including one of
another workspace of the same grant, is answered exactly like one that does
not exist, so nothing about it can be learned from a result, a count or an
error.

Card writes change cards as the person, through the same CardService as the
app: activity names the person and the connection's client. Frozen boards
refuse them as they refuse everyone; the Done gates treat them as an agent's.
"""

import hashlib
import json
import logging
import math
import uuid
from dataclasses import dataclass

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.exceptions import (
    ConflictError,
    ForbiddenError,
    GoneError,
    ResourceNotFoundError,
    ValidationError,
)
from app.models.notes.kinds import USER_NOTE
from app.models.user import User
from app.models.workspace import Workspace
from app.repositories.kanban.board import BoardRepository
from app.repositories.kanban.card import CardRepository
from app.repositories.mcp_card_receipts import McpCardReceiptRepository
from app.repositories.mcp_oauth import McpOAuthRepository
from app.repositories.personal_briefing import GrantScopedSources
from app.schemas.kanban.card import CardCreate, CardMoveRequest, CardUpdate
from app.schemas.mcp_delegated import (
    DelegatedBoard,
    DelegatedBoardDetail,
    DelegatedCard,
    DelegatedCardChange,
    DelegatedCardCreate,
    DelegatedCardMove,
    DelegatedCardMoved,
    DelegatedCardSummary,
    DelegatedCardUpdate,
    DelegatedDecision,
    DelegatedDecisionReceipt,
    DelegatedIdentity,
    DelegatedNote,
    DelegatedNoteCreate,
    DelegatedNoteSummary,
    DelegatedParticipantAdd,
    DelegatedParticipation,
    DelegatedWorkspace,
)
from app.schemas.notes.note import NoteCreate
from app.schemas.resolution_center import CenterQuery, ResolutionCenter
from app.schemas.shared_question import DecisionRead, DecisionSend
from app.services.kanban.board import BoardService
from app.services.kanban.card import CardService
from app.services.kanban.freeze_guard import assert_board_not_frozen
from app.services.media.canonicalize import MediaLinkCanonicalizer
from app.services.mcp_oauth import clock, scopes
from app.services.mcp_oauth.grants import LiveGrant, LiveWorkspace
from app.services.notes.content_text import build_preview
from app.services.notes.note import NoteService
from app.services.resolution_center import ResolutionCenterService
from app.services.shared_questions import (
    AgentChannel,
    SharedQuestionService,
    decision_url,
)


logger = logging.getLogger(__name__)


# What a new card is: its fingerprint, and what reaches CardService. Changing
# this set changes every stored receipt's fingerprint, so a retry across that
# deploy would read as a different intention.
CARD_INTENTION = frozenset(
    {
        "column_id",
        "title",
        "description",
        "card_type",
        "priority",
        "status",
        "labels",
        "due_date",
    }
)
CARD_UPDATE_FIELDS = tuple(
    field for field in DelegatedCardUpdate.model_fields if field != "clear"
)


def intention_fingerprint(**intention) -> str:
    """Same intention, same fingerprint. Values must already be JSON-ready."""
    return hashlib.sha256(
        json.dumps(
            intention, ensure_ascii=False, separators=(",", ":"), sort_keys=True
        ).encode()
    ).hexdigest()


def note_fingerprint(
    board_id: uuid.UUID, card_id: uuid.UUID, title: str, content: str
) -> str:
    """Where the note goes and what it says."""
    return intention_fingerprint(
        board_id=str(board_id), card_id=str(card_id), title=title, content=content
    )


def card_fingerprint(board_id: uuid.UUID, data: DelegatedCardCreate) -> str:
    """Where the card goes and what it says."""
    return intention_fingerprint(
        board_id=str(board_id), **data.model_dump(mode="json", include=CARD_INTENTION)
    )


@dataclass(frozen=True)
class _ActingIn:
    """The person behind the grant, in one granted workspace."""

    workspace: Workspace
    user: User


class DelegatedService:
    def __init__(
        self,
        db: AsyncSession,
        live: LiveGrant,
        workspace: LiveWorkspace | None,
        user: User,
    ):
        """`workspace` is the granted workspace the call names; None only for
        the calls that name none (who the person is, which workspaces)."""
        self.db = db
        self.live = live
        self.workspace = workspace
        self.user = user
        self.workspace_id = workspace.workspace.id if workspace is not None else None

    def identity(self) -> DelegatedIdentity:
        return DelegatedIdentity.model_validate(self.user)

    def workspaces(self) -> list[DelegatedWorkspace]:
        return [
            DelegatedWorkspace(
                id=here.workspace.id,
                slug=here.workspace.slug,
                name=here.workspace.name,
                permissions=[
                    scope for scope in here.scopes if scope in scopes.RESOURCE_SCOPES
                ],
            )
            for here in self.live.workspaces
        ]

    async def resolution_center(self, query: CenterQuery) -> ResolutionCenter:
        """The person's own watches and the approvals waiting on them, in the
        granted workspaces and there on the granted boards. Decision requests
        too, where the person allowed them for this connection. A continuation
        belongs to this connection alone."""
        deciding = self._reach(
            query.workspace, scopes.RESOLUTION_READ, scopes.DECISIONS_REQUEST
        )
        return await ResolutionCenterService(self.db).read_authorized(
            self._reach(query.workspace, scopes.RESOLUTION_READ),
            query,
            cursor_binding=("mcp-grant", str(self.live.grant.id)),
            question_sources=deciding if deciding.granted_workspace_ids else None,
        )

    async def request_decision(
        self, board_identifier: str, data: DecisionSend
    ) -> tuple[DelegatedDecisionReceipt, bool]:
        """(receipt, sent): the person's agent asks a member of this workspace
        for a decision on a card or note this connection can read. False when
        a retry found the request it had already sent."""
        if self.workspace.role not in scopes.WRITING_ROLES:
            raise ForbiddenError(
                "Your role in this workspace does not allow request_decision.",
                error_code="insufficient_scope",
                error_params={"scope": scopes.DECISIONS_REQUEST, "reason": "role"},
            )
        # A remote client may repeat a call it never saw answered. Only a key
        # keeps that from asking again once the request was answered.
        if data.client_request_id is None:
            raise ValidationError(
                "Send client_request_id: a UUID you generate once for this "
                "decision request and send again unchanged if you retry, so a "
                "retry never asks the person twice.",
                error_code="mcp_decision_request_id_required",
            )
        board_id = await self._granted_board_id(board_identifier)
        if data.source_type == "card":
            await CardService(self.db).get_card(data.source_id, board_id)
        else:
            self._delegable(
                await NoteService(self.db).get_note_read(
                    data.source_id, self.workspace_id
                ),
                board_id,
            )
        request, sent = await self._decisions(board_id).send_from_agent(
            data,
            AgentChannel(label=self.live.channel, mcp_grant_id=self.live.grant.id),
        )
        return (
            DelegatedDecisionReceipt(
                **self._delegable_decision(request).model_dump(),
                delivery="sent" if sent else "already_sent",
            ),
            sent,
        )

    async def decision_request(
        self, board_identifier: str, question_id: uuid.UUID
    ) -> DelegatedDecision:
        """One request the person sent or was asked on a granted board."""
        board_id = await self._granted_board_id(board_identifier)
        return self._delegable_decision(
            await self._decisions(board_id).read_visible(question_id)
        )

    def _decisions(self, board_id: uuid.UUID) -> SharedQuestionService:
        slug = self.workspace.workspace.slug
        return SharedQuestionService(
            self.db,
            _ActingIn(workspace=self.workspace.workspace, user=self.user),
            board_id,
            sources=self._reach(slug, scopes.DECISIONS_REQUEST),
        )

    @staticmethod
    def _delegable_decision(decision: DecisionRead) -> DelegatedDecision:
        return DelegatedDecision(
            **decision.model_dump(exclude={"can_resolve", "source_scope"}),
            url=decision_url(decision.workspace, decision.board_id, decision.id),
        )

    def _reach(self, workspace_slug: str | None, *needed: str) -> GrantScopedSources:
        """The person's own items in the granted workspaces whose scopes
        include every one of `needed`, and there on the granted boards."""
        reached = [
            here for here in self.live.workspaces if set(needed) <= set(here.scopes)
        ]
        return GrantScopedSources(
            user_id=self.user.id,
            workspace=workspace_slug,
            granted_workspace_ids=frozenset(here.workspace.id for here in reached),
            all_boards_workspace_ids=frozenset(
                here.workspace.id for here in reached if here.all_boards
            ),
            chosen_board_ids=frozenset(
                board_id
                for here in reached
                if not here.all_boards
                for board_id in here.board_ids
            ),
        )

    async def boards(self) -> list[DelegatedBoard]:
        boards = await BoardService(self.db).list_boards(self.workspace_id)
        return [
            DelegatedBoard.model_validate(board)
            for board in boards
            if board.id in self.workspace.board_ids
        ]

    async def board(self, board_identifier: str) -> DelegatedBoardDetail:
        board_id = await self._granted_board_id(board_identifier)
        board = await BoardService(self.db).get_full_board(board_id, self.workspace_id)
        await self._board_was_read()
        return DelegatedBoardDetail.model_validate(board)

    async def search_cards(
        self, board_identifier: str, *, summary_only: bool, **filters
    ) -> list[DelegatedCard] | list[DelegatedCardSummary]:
        board_id = await self._granted_board_id(board_identifier)
        cards = await CardService(self.db).search_cards(
            board_id, self.workspace_id, **filters
        )
        await self._board_was_read()
        shape = DelegatedCardSummary if summary_only else DelegatedCard
        return [shape.model_validate(card) for card in cards]

    async def card(
        self, board_identifier: str, card_id: uuid.UUID, *, as_markdown: bool
    ) -> DelegatedCard:
        board_id = await self._granted_board_id(board_identifier)
        card = await CardService(self.db).get_card(
            card_id, board_id, as_markdown=as_markdown
        )
        await self._board_was_read()
        return DelegatedCard.model_validate(card)

    async def resolve_card(self, board_identifier: str, prefix: str) -> DelegatedCard:
        board_id = await self._granted_board_id(board_identifier)
        card = await CardService(self.db).resolve_card_by_prefix(board_id, prefix)
        await self._board_was_read()
        return DelegatedCard.model_validate(card)

    async def notes_page(
        self,
        board_identifier: str,
        *,
        card_id: uuid.UUID | None,
        kinds: list[str] | None,
        q: str | None,
        limit: int,
        offset: int,
        summary_only: bool,
    ) -> tuple[list[DelegatedNote] | list[DelegatedNoteSummary], int]:
        """Ordinary notes on cards of this board, and how many there are. The
        count is of what this grant can list, never of what the board holds."""
        board_id = await self._granted_board_id(board_identifier)
        if card_id is not None:
            await CardService(self.db).get_card(card_id, board_id)
        if kinds is not None and USER_NOTE not in kinds:
            return [], 0
        notes, total = await NoteService(self.db).list_notes_page(
            workspace_id=self.workspace_id,
            board_id=board_id,
            card_id=card_id,
            linked_to_card_only=True,
            kinds=[USER_NOTE],
            q=q,
            limit=limit,
            offset=offset,
        )
        await self._board_was_read()
        if summary_only:
            return [
                DelegatedNoteSummary(
                    id=note.id,
                    board_id=note.board_id,
                    card_id=note.card_id,
                    title=note.title,
                    preview=build_preview(note.content, note.content_text),
                    kind=note.kind,
                    created_at=note.created_at,
                    updated_at=note.updated_at,
                )
                for note in notes
            ], total
        return [DelegatedNote.model_validate(note) for note in notes], total

    async def note(
        self, board_identifier: str, note_id: uuid.UUID, *, as_markdown: bool
    ) -> DelegatedNote:
        board_id = await self._granted_board_id(board_identifier)
        note = await NoteService(self.db).get_note_read(
            note_id, self.workspace_id, as_markdown=as_markdown
        )
        delegable = self._delegable(note, board_id)
        await self._board_was_read()
        return delegable

    async def resolve_note(self, board_identifier: str, prefix: str) -> DelegatedNote:
        board_id = await self._granted_board_id(board_identifier)
        note = await NoteService(self.db).resolve_note_by_prefix(
            self.workspace_id,
            prefix,
            board_id=board_id,
            kind=USER_NOTE,
            linked_to_card_only=True,
        )
        delegable = self._delegable(note, board_id)
        await self._board_was_read()
        return delegable

    async def create_note(
        self, board_identifier: str, data: DelegatedNoteCreate
    ) -> tuple[DelegatedNote, bool]:
        """(note, created): False when the same intention was already saved by
        this connection and its note is returned instead of a second one."""
        request_id = _required_request_id(
            data.client_request_id, "note", error_code="mcp_note_request_id_required"
        )
        if data.card_id is None:
            raise ValidationError(
                "Send card_id: a note left through a remote connection always "
                "belongs to a card.",
                error_code="mcp_note_card_required",
            )
        board_id = await self._granted_board_id(board_identifier)
        await CardService(self.db).get_card(data.card_id, board_id)

        fingerprint = note_fingerprint(board_id, data.card_id, data.title, data.content)
        receipts = McpOAuthRepository(self.db)
        notes = NoteService(self.db)
        # A savepoint, so a refusal further in (a frozen board, a lost role)
        # withdraws the claim and the same key can be retried later.
        async with self.db.begin_nested():
            receipt_id = await receipts.claim_note_receipt(
                grant_id=self.live.grant.id,
                client_request_id=request_id,
                board_id=board_id,
                card_id=data.card_id,
                fingerprint=fingerprint,
            )
            if receipt_id is not None:
                note = await notes.create_note(
                    self.workspace_id,
                    NoteCreate(
                        title=data.title,
                        content=data.content,
                        card_id=data.card_id,
                        kind=USER_NOTE,
                    ),
                    self.user.id,
                    board_id,
                )
                await receipts.complete_note_receipt(receipt_id, note.id)
                return self._delegable(note, board_id), True

        receipt = await receipts.get_note_receipt(self.live.grant.id, request_id)
        if receipt is None or receipt.fingerprint != fingerprint:
            raise ConflictError(
                "This client_request_id was already used for a different note. "
                "Use a new client_request_id for a new note.",
                error_code="client_request_conflict",
            )
        saved = (
            await notes.note_repo.get_current(receipt.note_id)
            if receipt.note_id is not None
            else None
        )
        if saved is None or saved.board_id != board_id or saved.card_id != data.card_id:
            raise GoneError("The note saved by this request is no longer there")
        return self._delegable(saved, board_id), False

    async def create_card(
        self, board_identifier: str, data: DelegatedCardCreate
    ) -> tuple[DelegatedCardSummary, bool]:
        """(card, created): False when this connection already created a card
        for this request id, which is then returned as it is now."""
        request_id = _required_request_id(
            data.client_request_id, "card", error_code="mcp_card_request_id_required"
        )
        board_id = await self._granted_board_id(board_identifier)
        fingerprint = card_fingerprint(board_id, data)
        receipts = McpCardReceiptRepository(self.db)
        cards = CardService(self.db)
        # A savepoint, so a refusal further in (a frozen board, a column of
        # another board, a Done gate) withdraws the claim and the same key
        # can be retried later.
        async with self.db.begin_nested():
            receipt_id = await receipts.claim(
                grant_id=self.live.grant.id,
                client_request_id=request_id,
                board_id=board_id,
                fingerprint=fingerprint,
            )
            if receipt_id is not None:
                card = await cards.create_card(
                    board_id,
                    CardCreate(**data.model_dump(include=CARD_INTENTION)),
                    self.user.id,
                    workspace_id=self.workspace_id,
                )
                await receipts.complete(receipt_id, card.id)
                return DelegatedCardSummary.model_validate(card), True

        receipt = await receipts.get(self.live.grant.id, request_id)
        if receipt is None or receipt.fingerprint != fingerprint:
            raise ConflictError(
                "This client_request_id was already used for a different card. "
                "Use a new client_request_id for a new card.",
                error_code="client_request_conflict",
            )
        saved = (
            await cards.card_repo.get_by_id(receipt.card_id)
            if receipt.card_id is not None
            else None
        )
        if saved is None or saved.board_id != board_id:
            raise GoneError("The card created by this request is no longer there")
        return DelegatedCardSummary.model_validate(saved), False

    async def update_card(
        self, board_identifier: str, card_id: uuid.UUID, data: DelegatedCardUpdate
    ) -> DelegatedCardChange:
        """Writes only the fields whose value differs from the card's, so a
        replayed update writes nothing and records no second activity."""
        board_id = await self._granted_board_id(board_identifier)
        await assert_board_not_frozen(self.db, board_id)
        cards = CardService(self.db)
        card = await cards.get_card(card_id, board_id)

        requested = data.requested()
        # Compared the way it would be stored: CardUpdate's normalisation,
        # then the media links CardService canonicalises.
        wanted = CardUpdate(**requested).model_dump(exclude_unset=True)
        if "description" in wanted:
            wanted["description"] = await MediaLinkCanonicalizer(self.db).rich_text(
                self.workspace_id, wanted["description"]
            )
        changed = [
            field
            for field in CARD_UPDATE_FIELDS
            if field in wanted
            and not _holds(field, getattr(card, field), wanted[field])
        ]
        if not changed:
            return DelegatedCardChange(
                card=DelegatedCardSummary.model_validate(card), changed=[]
            )
        updated = await cards.update_card(
            card_id,
            board_id,
            CardUpdate(**{field: requested[field] for field in changed}),
            workspace_id=self.workspace_id,
            actor_id=self.user.id,
        )
        return DelegatedCardChange(
            card=DelegatedCardSummary.model_validate(updated), changed=changed
        )

    async def move_card(
        self, board_identifier: str, card_id: uuid.UUID, data: DelegatedCardMove
    ) -> DelegatedCardMoved:
        if data.position is not None and not math.isfinite(data.position):
            raise ValidationError(
                "position must be a finite number: one between the positions of "
                "the two cards it goes between, from get_board. Omit it to put "
                "the card at the end of the column.",
                error_code="mcp_card_position_not_finite",
            )
        board_id = await self._granted_board_id(board_identifier)
        await assert_board_not_frozen(self.db, board_id)
        cards = CardService(self.db)
        card = await cards.get_card(card_id, board_id)
        # Appending to the column the card is already in would only shuffle
        # it to the end: a replayed move must leave it where it is.
        if data.position is None and card.column_id == data.column_id:
            return DelegatedCardMoved(
                card=DelegatedCardSummary.model_validate(card), moved=False
            )
        was_at = (card.column_id, card.position)
        moved = await cards.move_card(
            card_id,
            board_id,
            CardMoveRequest(column_id=data.column_id, position=data.position),
            workspace_id=self.workspace_id,
            actor_id=self.user.id,
        )
        return DelegatedCardMoved(
            card=DelegatedCardSummary.model_validate(moved),
            moved=(moved.column_id, moved.position) != was_at,
        )

    async def add_card_participant(
        self, board_identifier: str, card_id: uuid.UUID, data: DelegatedParticipantAdd
    ) -> DelegatedParticipation:
        """The person behind the connection joins the card. Already on it: the
        role they hold is kept and reported, and nothing is written."""
        board_id = await self._granted_board_id(board_identifier)
        await assert_board_not_frozen(self.db, board_id)
        card_repo = CardRepository(self.db)
        # Locked so concurrent calls for one card take turns: the later ones
        # find the person already there instead of racing to insert.
        card = await card_repo.get_for_update(card_id)
        if card is None or card.board_id != board_id:
            raise ResourceNotFoundError()

        held = await card_repo.get_participant(card_id, self.user.id)
        if held is None:
            try:
                async with self.db.begin_nested():
                    await CardService(self.db).add_participant(
                        card_id,
                        board_id,
                        self.user.id,
                        data.role.value,
                        workspace_id=self.workspace_id,
                        actor_id=self.user.id,
                    )
                return DelegatedParticipation(
                    card_id=card_id, board_id=board_id, role=data.role.value, added=True
                )
            except IntegrityError:
                # Inserted by a concurrent call after all; the card itself
                # vanishing would also land here.
                held = await card_repo.get_participant(card_id, self.user.id)
                if held is None:
                    raise ResourceNotFoundError() from None
        return DelegatedParticipation(
            card_id=card_id, board_id=board_id, role=held.role, added=False
        )

    async def _board_was_read(self) -> None:
        """Called once a board-scoped read has succeeded. Only the first one
        per grant writes anything."""
        grant = self.live.grant
        if grant.first_board_read_at is not None:
            return
        if await McpOAuthRepository(self.db).mark_first_board_read(grant.id, clock.now()):
            logger.info(
                "mcp grant first board read grant=%s user=%s", grant.id, grant.user_id
            )

    async def _granted_board_id(self, board_identifier: str) -> uuid.UUID:
        try:
            board_id = uuid.UUID(board_identifier)
        except ValueError:
            board = await BoardRepository(self.db).get_by_slug(
                self.workspace_id, board_identifier
            )
            board_id = board.id if board is not None else None
        # This workspace's boards only, never the grant's union: a board of
        # another granted workspace is not found under this one's slug.
        if board_id not in self.workspace.board_ids:
            raise ResourceNotFoundError()
        return board_id

    @staticmethod
    def _delegable(note, board_id: uuid.UUID) -> DelegatedNote:
        if note.board_id != board_id or note.card_id is None or note.kind != USER_NOTE:
            raise ResourceNotFoundError()
        return DelegatedNote.model_validate(note)


def _required_request_id(raw: str | None, thing: str, *, error_code: str) -> uuid.UUID:
    try:
        return uuid.UUID(raw or "")
    except ValueError:
        raise ValidationError(
            f"Send client_request_id: a UUID you generate once for this {thing} and "
            "send again unchanged if you retry, so a retry never leaves a "
            f"second {thing}.",
            error_code=error_code,
        ) from None


def _holds(field: str, stored, wanted) -> bool:
    if field == "labels":
        # No labels is no labels, however the column happens to hold it.
        return (stored or []) == (wanted or [])
    return stored == wanted
