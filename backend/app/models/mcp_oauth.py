# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid
from datetime import datetime

from sqlalchemy import (
    CHAR,
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    String,
    UniqueConstraint,
    false,
    func,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.types import JSON

from app.models.base import Base, TimestampMixin, UUIDMixin

REGISTRATION_METADATA_DOCUMENT = "metadata_document"
REGISTRATION_PREREGISTERED = "preregistered"

TOKEN_KIND_ACCESS = "access"
TOKEN_KIND_REFRESH = "refresh"


class McpOAuthClient(Base, UUIDMixin, TimestampMixin):
    """An agent application that may ask people for a connection.

    For a metadata-document client the row is a cache of what its own URL
    published; name, logo and links are that client's claims, never ours.
    """

    __tablename__ = "mcp_oauth_clients"

    client_id: Mapped[str] = mapped_column(String(1024), unique=True, index=True)
    registration: Mapped[str] = mapped_column(String(32))
    client_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    client_uri: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    logo_uri: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    redirect_uris: Mapped[list] = mapped_column(JSON)
    grant_types: Mapped[list] = mapped_column(JSON)
    # NULL for a pre-registered client, which has no document to go stale.
    metadata_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class McpGrant(Base, UUIDMixin, TimestampMixin):
    """One connection a person authorized: this person, this client, these
    workspaces, in each either every board or exactly the chosen ones, and
    exactly these scopes. Tokens are handles to it, so narrowing or revoking
    it applies to the next call."""

    __tablename__ = "mcp_grants"

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    client_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("mcp_oauth_clients.id", ondelete="CASCADE")
    )
    # The primary workspace: always one of `workspaces`, re-pointed when it
    # leaves the grant. Code that predates several workspaces reads only this.
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE")
    )
    scopes: Mapped[list] = mapped_column(JSON)
    # The MCP resource the person consented for; tokens are only valid there.
    resource: Mapped[str] = mapped_column(String(1024))
    revoked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    revoked_reason: Mapped[str | None] = mapped_column(String(64), nullable=True)
    last_used_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # When the connection first read a board it was granted: the difference
    # between a client that holds tokens and one that is actually working.
    first_board_read_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    client: Mapped["McpOAuthClient"] = relationship(lazy="raise")
    workspaces: Mapped[list["McpGrantWorkspace"]] = relationship(
        back_populates="grant", cascade="all, delete-orphan", lazy="raise"
    )
    boards: Mapped[list["McpGrantBoard"]] = relationship(
        back_populates="grant", cascade="all, delete-orphan", lazy="raise"
    )


class McpGrantWorkspace(Base):
    """A workspace named in a grant. With `all_boards` the grant reaches every
    board there, including ones created later, and names none of them in
    `mcp_grant_boards`; without it, it reaches exactly the boards it names."""

    __tablename__ = "mcp_grant_workspaces"

    grant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("mcp_grants.id", ondelete="CASCADE"),
        primary_key=True,
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="CASCADE"),
        primary_key=True,
        index=True,
    )
    all_boards: Mapped[bool] = mapped_column(Boolean, server_default=false())
    # Kept while the workspace stays chosen: the longest-held one becomes the
    # primary when the primary leaves the grant.
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    grant: Mapped["McpGrant"] = relationship(back_populates="workspaces", lazy="raise")


class McpGrantBoard(Base):
    """A board named in a grant, in whichever of its workspaces holds it. A
    board created later is never here until its person consents to it."""

    __tablename__ = "mcp_grant_boards"

    grant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("mcp_grants.id", ondelete="CASCADE"),
        primary_key=True,
    )
    board_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("boards.id", ondelete="CASCADE"),
        primary_key=True,
        index=True,
    )

    grant: Mapped["McpGrant"] = relationship(back_populates="boards", lazy="raise")


class McpOAuthCode(Base, UUIDMixin):
    """A one-use authorization code. Only its digest is stored."""

    __tablename__ = "mcp_oauth_codes"

    code_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    grant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("mcp_grants.id", ondelete="CASCADE"), index=True
    )
    redirect_uri: Mapped[str] = mapped_column(String(2048))
    code_challenge: Mapped[str] = mapped_column(String(128))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    consumed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class McpOAuthToken(Base, UUIDMixin):
    """An access or refresh token of a grant. Only its digest is stored."""

    __tablename__ = "mcp_oauth_tokens"
    __table_args__ = (Index("ix_mcp_oauth_tokens_expires_at", "expires_at"),)

    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    kind: Mapped[str] = mapped_column(String(16))
    grant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("mcp_grants.id", ondelete="CASCADE"), index=True
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # Refresh tokens only: when this token was exchanged for its successor.
    rotated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # Refresh tokens only: when the one exchange allowed after rotation, inside
    # the reuse leeway, was answered. Any later presentation is reuse.
    replayed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class McpNoteReceipt(Base, UUIDMixin):
    """One connection's retryable note, keyed by the request id its client
    chose. Written in the same transaction as the note it names: a committed
    receipt always had a note, and `note_id` NULL afterwards means that note
    was deleted, so a retry is told so instead of writing again.

    Separate from the excerpt receipts a person's own session keeps: the same
    key in both is two unrelated saves."""

    __tablename__ = "mcp_note_receipts"
    __table_args__ = (
        UniqueConstraint(
            "grant_id", "client_request_id", name="uq_mcp_note_receipts_request"
        ),
    )

    grant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("mcp_grants.id", ondelete="CASCADE")
    )
    client_request_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    board_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("boards.id", ondelete="CASCADE")
    )
    card_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("cards.id", ondelete="SET NULL"), nullable=True
    )
    # sha256 of the canonical intention: destination, title and content.
    fingerprint: Mapped[str] = mapped_column(CHAR(64))
    note_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("notes.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class McpCardReceipt(Base, UUIDMixin):
    """One connection's retryable card creation, keyed by the request id its
    client chose. Written in the same transaction as the card it names, like
    a note receipt: `card_id` NULL afterwards means that card was deleted."""

    __tablename__ = "mcp_card_receipts"
    __table_args__ = (
        UniqueConstraint(
            "grant_id", "client_request_id", name="uq_mcp_card_receipts_request"
        ),
    )

    grant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("mcp_grants.id", ondelete="CASCADE")
    )
    client_request_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    board_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("boards.id", ondelete="CASCADE")
    )
    # sha256 of the canonical intention: where the card goes and what it says.
    fingerprint: Mapped[str] = mapped_column(CHAR(64))
    card_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("cards.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
