// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Check, ChevronRight, Ellipsis, Hash, Link2, Snowflake, Trash2 } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { StatusLabel } from "@/components/signal";
import { CardPriorityLabel, CardTypeLabel } from "./CardFacets";
import { sheetIconButton, sheetLink } from "./card-sheet/sheet-styles";
import type { Card, CardType, Priority } from "@/types/kanban";

interface Props {
  card: Card;
  slug: string;
  boardId: string;
  boardName?: string;
  columnName?: string;
  titleId: string;
  title: string;
  cardType: CardType;
  priority: Priority;
  status: string;
  /** Unmet upstream dependencies once they are read; undefined until then. */
  unmetBlockerCount?: number;
  isFrozen: boolean;
  canEdit: boolean;
  onTitleChange: (title: string) => void;
  onShowParticipants: () => void;
  onShowDependencies: () => void;
  linkCopied: boolean;
  idCopied: boolean;
  onCopyLink: () => void;
  onCopyId: () => void;
  deleteDisabled: boolean;
  onDelete: () => void;
}

export function CardSheetHeader({
  card, slug, boardId, boardName, columnName, titleId, title, cardType, priority, status, unmetBlockerCount,
  isFrozen, canEdit, onTitleChange, onShowParticipants, onShowDependencies, linkCopied, idCopied,
  onCopyLink, onCopyId, deleteDisabled, onDelete,
}: Props) {
  const { t } = useTranslation();
  const primary = card.participants?.find((person) => person.role === "hero");
  const ownerName = primary?.agent?.name || primary?.user?.name || primary?.user?.email;
  const blocked = card.dependency_status === "blocked";
  return (
    // A div, not a <header>: inside the portalled dialog a <header> becomes a second page banner.
    <div className="shrink-0 px-[16px] sm:pl-[30px] sm:pr-[28px] sm:pt-[16px]">
      {/* Below 640px this row is the sheet's top bar; the built-in close sits at its left edge.
          On a pointer the close sits at the row's right end, so the row leaves it room. */}
      <div className="-mx-[16px] flex min-h-[52px] items-center gap-[2px] border-b border-border pl-[52px] pr-[4px] sm:mx-0 sm:min-h-[32px] sm:border-b-0 sm:pl-0 sm:pr-[26px]">
        <nav aria-label={t("cards.sheet.location")} className="mr-[6px] flex min-w-0 flex-1 items-center gap-[8px] text-body font-medium text-ink-2 sm:text-small">
          {boardName ? (
            <>
              <Link to={`/${slug}/boards/${boardId}/kanban`} className={`${sheetLink} truncate`}>{boardName}</Link>
              <ChevronRight aria-hidden className="size-[13px] shrink-0 text-muted-foreground" />
            </>
          ) : null}
          {columnName ? <span className="truncate">{t("cards.sheet.columnCrumb", { name: columnName })}</span> : null}
        </nav>
        <button type="button" className={sheetIconButton} aria-label={t("cards.sheet.copyLink")} onClick={onCopyLink}>
          {linkCopied ? <Check aria-hidden className="size-[16px] text-live" /> : <Link2 aria-hidden className="size-[16px]" />}
        </button>
        <span role="status" className="sr-only">{linkCopied ? t("cards.actions.linkCopied") : ""}</span>
        <DropdownMenu>
          <DropdownMenuTrigger aria-label={t("cards.actions.more")} className={sheetIconButton}>
            <Ellipsis aria-hidden className="size-[16px]" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={onCopyId} closeOnClick={false}>
              {idCopied ? (
                <Check aria-hidden className="mr-[8px] size-[16px] text-live" />
              ) : (
                <Hash aria-hidden className="mr-[8px] size-[16px]" />
              )}
              {idCopied ? t("cards.actions.idCopied") : t("cards.actions.copyId")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              aria-disabled={deleteDisabled}
              className="text-failure aria-disabled:opacity-50"
              onClick={() => {
                if (!deleteDisabled) onDelete();
              }}
            >
              <Trash2 aria-hidden className="mr-[8px] size-[16px]" />
              {t("cards.actions.delete")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <CardTitleField
        id={titleId}
        value={title}
        label={t("cards.titleLabel")}
        readOnly={!canEdit}
        onChange={onTitleChange}
      />
      <div className="mt-[8px] flex flex-wrap items-center gap-x-[16px] gap-y-[6px] text-small">
        {blocked && (
          <>
            <StatusLabel kind="failure">
              {unmetBlockerCount ? t("cards.sheet.blockedBy", { n: unmetBlockerCount }) : t("cards.sheet.blocked")}
            </StatusLabel>
            <button type="button" className={sheetLink} onClick={onShowDependencies}>
              {t("cards.sheet.viewBlockers")}
            </button>
          </>
        )}
        {card.has_pending_approval && (
          <>
            <StatusLabel kind="waiting">{t("cards.awaitingApproval")}</StatusLabel>
            <Link
              to={`/${slug}/approvals${card.pending_approval_id ? `?approval=${encodeURIComponent(card.pending_approval_id)}` : ""}`}
              className={sheetLink}
            >
              {t("cards.viewApproval")}
            </Link>
          </>
        )}
        {isFrozen && (
          <span className="inline-flex items-center gap-[6px] text-ink-2">
            <Snowflake aria-hidden className="size-[14px]" />
            {t("kanban.frozen.actionDisabled")}
          </span>
        )}
        {status && <span className="text-ink-2">{t("cards.sheet.statusFact", { status })}</span>}
        {/* The board's own type and priority labels, so the sheet says them exactly as the card does. */}
        <CardTypeLabel type={cardType} className="text-ink-2" />
        {priority !== "none" && <CardPriorityLabel priority={priority} className="text-ink-2" />}
        <button type="button" className={sheetLink} onClick={onShowParticipants}>
          {ownerName ? t("cards.sheet.ownerLink", { name: ownerName }) : t("cards.sheet.unassigned")}
        </button>
      </div>
    </div>
  );
}

// A title is one line of text that may wrap. The invisible copy after the textarea sizes the
// shared grid cell, so the field grows and shrinks with the text and with the sheet's width
// (and after the display face loads) without measuring anything in script.
function CardTitleField({ id, value, label, readOnly, onChange }: {
  id: string;
  value: string;
  label: string;
  readOnly: boolean;
  onChange: (value: string) => void;
}) {
  function keepOnOneLine(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.nativeEvent.isComposing) event.preventDefault();
  }
  return (
    <div
      data-value={`${value} `}
      className="mt-[14px] grid font-display text-[22px] font-semibold leading-[28px] tracking-[-0.012em] text-foreground after:invisible after:whitespace-pre-wrap after:break-words after:content-[attr(data-value)] after:[grid-area:1/1] sm:mt-[10px] sm:text-[24px] sm:leading-[30px]"
    >
      <textarea
        id={id}
        rows={1}
        value={value}
        aria-label={label}
        placeholder={label}
        readOnly={readOnly}
        onKeyDown={keepOnOneLine}
        onChange={(event) => onChange(event.target.value.replace(/\s*[\r\n]+\s*/g, " "))}
        className="resize-none overflow-hidden break-words rounded-[2px] border-0 bg-transparent p-0 [font:inherit] [grid-area:1/1] [letter-spacing:inherit] placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
      />
    </div>
  );
}
