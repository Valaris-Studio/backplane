// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { AlertTriangle, Check, Hash, Link2, MoreVertical, Trash2 } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { Card, CardType } from "@/types/kanban";

interface Props {
  card: Card;
  slug: string;
  boardName?: string;
  titleId: string;
  title: string;
  cardType: CardType;
  status: string;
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
  card, slug, boardName, titleId, title, cardType, status, isFrozen, canEdit,
  onTitleChange, onShowParticipants, onShowDependencies, linkCopied, idCopied,
  onCopyLink, onCopyId, deleteDisabled, onDelete,
}: Props) {
  const { t } = useTranslation();
  const primary = card.participants?.find((person) => person.role === "hero");
  const ownerName = primary?.agent?.name || primary?.user?.name || primary?.user?.email;
  return (
    <>
      <header className="shrink-0 px-4 pb-3 pt-4 sm:px-6">
        <div className="flex min-h-5 items-center gap-2 pr-16 text-xs text-muted-foreground">
          {boardName && <><span className="truncate">{boardName}</span><span aria-hidden>/</span></>}
          <span>{t("boardTabs.kanban")}</span>
        </div>
        <div className="absolute right-12 top-3 z-20">
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={t("cards.actions.more")}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              <MoreVertical className="h-4 w-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={onCopyLink} closeOnClick={false}>
                {linkCopied ? (
                  <Check className="mr-2 h-4 w-4 text-[color:var(--color-success)]" />
                ) : (
                  <Link2 className="mr-2 h-4 w-4" />
                )}
                {linkCopied ? t("cards.actions.linkCopied") : t("cards.actions.copyLink")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onCopyId} closeOnClick={false}>
                {idCopied ? (
                  <Check className="mr-2 h-4 w-4 text-[color:var(--color-success)]" />
                ) : (
                  <Hash className="mr-2 h-4 w-4" />
                )}
                {idCopied ? t("cards.actions.idCopied") : t("cards.actions.copyId")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                aria-disabled={deleteDisabled}
                className="text-destructive aria-disabled:opacity-50"
                onClick={() => {
                  if (!deleteDisabled) onDelete();
                }}
              >
                <Trash2 aria-hidden className="mr-2 size-4" />
                {t("cards.actions.delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <Input
          id={titleId}
          className="mt-2 h-auto min-h-9 border-transparent bg-transparent px-0.5 py-0 font-display tracking-tight text-xl font-semibold leading-tight shadow-none md:text-2xl"
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
          placeholder={t("cards.titleLabel")}
          aria-label={t("cards.titleLabel")}
          readOnly={!canEdit}
        />
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-1.5 rounded-full bg-primary" />
            {status}
          </span>
          <span aria-hidden>·</span>
          <span>{t(`cards.types.${cardType}`)}</span>
          <span aria-hidden>·</span>
          <button type="button" className="rounded-sm text-start text-foreground hover:underline focus-visible:outline-ring" onClick={onShowParticipants}>
            {ownerName ? t("cards.sheet.owner", { name: ownerName }) : t("cards.sheet.unassigned")}
          </button>
        </div>
      </header>
      {(isFrozen || card.has_pending_approval || card.dependency_status === "blocked") && (
        <div
          role="note"
          className={cn(
            "flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm sm:px-6",
            isFrozen ? "bg-info/15 text-info-foreground" : "bg-warning/15 text-warning-foreground",
          )}
        >
          <AlertTriangle aria-hidden className="size-3.5 shrink-0" />
          {isFrozen && <span>{t("kanban.frozen.actionDisabled")}</span>}
          {card.has_pending_approval && (
            <>
              <span>{t("cards.awaitingApproval")}</span>
              <Link
                to={`/${slug}/approvals${card.pending_approval_id ? `?approval=${encodeURIComponent(card.pending_approval_id)}` : ""}`}
                className="font-medium underline decoration-current/60 underline-offset-2"
              >
                {t("cards.viewApproval")}
              </Link>
            </>
          )}
          {card.dependency_status === "blocked" && (
            <button type="button" className="font-medium underline decoration-current/60 underline-offset-2" onClick={onShowDependencies}>
              {t("cards.sheet.viewBlockers")}
            </button>
          )}
        </div>
      )}
    </>
  );
}
