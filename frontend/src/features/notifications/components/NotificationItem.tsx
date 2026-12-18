// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Trans, useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { Bot, ChevronRight } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatExactDateTime, formatWhen } from "@/lib/format";
import { initials } from "@/features/timeline/utils/humanize";
import type { NotificationRead } from "../api/notifications-api";
import {
  isUnread,
  mentionTargetLabel,
  notificationCopy,
} from "../utils/category-copy";
import { resolutionCenterLink } from "@/features/resolution/decision-links";
import { notificationRoute } from "../utils/link-to-route";

const INLINE_LINK =
  "rounded-sm font-semibold text-foreground underline decoration-control decoration-1 underline-offset-4 hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const ACTION_LINK = cn(INLINE_LINK, "mt-1 inline-flex min-h-8 items-center text-xs");

interface NotificationItemProps {
  notification: NotificationRead;
  /** The inbox's current workspace scope; the link's own slug still wins. */
  slug?: string;
  onMarkRead: (id: string) => void;
  onNavigate: () => void;
}

export function NotificationItem({
  notification,
  slug,
  onMarkRead,
  onNavigate,
}: NotificationItemProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const unread = isUnread(notification);
  const { title, body } = notificationCopy(notification, t);
  const route = notificationRoute(notification, slug);

  const actorName =
    (notification.params.actor_name as string | undefined) ??
    (notification.params.actor_email as string | undefined) ??
    null;

  function followLink() {
    if (unread) onMarkRead(notification.id);
    onNavigate();
  }

  function activate() {
    if (unread) onMarkRead(notification.id);
    if (route) {
      navigate(route);
      onNavigate();
    }
  }

  return (
    <li
      data-unread={unread || undefined}
      className="group relative flex gap-3 border-b border-border px-2 py-3 text-left transition-colors duration-150 ease-out hover:bg-surface-1"
    >
      {/* Unread reads by an ink dot, the title's weight and a word for screen readers; read rows
          reserve the dot's column so titles stay aligned. */}
      <span
        aria-hidden
        className={cn(
          "mt-2 h-2 w-2 shrink-0 rounded-full",
          unread ? "bg-foreground" : "bg-transparent",
        )}
      />
      {unread ? <span className="sr-only">{t("notifications.unread")}</span> : null}

      <Avatar className="h-8 w-8">
        <AvatarFallback className="text-xs">
          {notification.is_agent_actor ? (
            <Bot className="h-3.5 w-3.5" />
          ) : actorName ? (
            initials(actorName)
          ) : (
            "•"
          )}
        </AvatarFallback>
      </Avatar>

      <div className="min-w-0 flex-1 space-y-0.5 text-left">
        <button
          type="button"
          onClick={activate}
          className="flex w-full items-baseline justify-between gap-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background"
        >
          <p
            className={cn(
              "truncate text-body",
              unread ? "font-semibold text-foreground" : "font-medium text-ink-2",
            )}
          >
            {title}
          </p>
          <time
            dateTime={notification.created_at}
            title={formatExactDateTime(notification.created_at)}
            className="shrink-0 text-xs tabular-nums text-ink-2"
          >
            <span aria-hidden="true">{formatWhen(notification.created_at)}</span>
            <span className="sr-only">{formatExactDateTime(notification.created_at)}</span>
          </time>
        </button>
        {body ? (
          <p className="line-clamp-2 text-[13px] leading-5 text-ink-2">
            {notification.category === "mention" && route ? (
              <Trans
                i18nKey="notifications.category.mention.bodyLinked"
                values={{ card: mentionTargetLabel(notification, t) }}
                components={{
                  target: (
                    <Link
                      to={route}
                      onClick={followLink}
                      className={INLINE_LINK}
                    />
                  ),
                }}
              />
            ) : (
              body
            )}
          </p>
        ) : null}
        {notification.category === "mention" && ["card", "note"].includes(notification.entity_type) && (
          <Link to={resolutionCenterLink(slug, { mention: notification.id })}
            className={cn(ACTION_LINK, "mr-4")}
            onClick={onNavigate}>{t("resolution.keep")}</Link>
        )}
        {route ? (
          <Link
            to={route}
            onClick={followLink}
            className={cn(ACTION_LINK, "gap-0.5")}
          >
            {t("notifications.open")}
            <ChevronRight className="h-3 w-3" />
          </Link>
        ) : null}
      </div>

      {unread ? (
        <Button
          variant="ghost"
          size="sm"
          className="h-8 self-start px-2 text-xs"
          aria-label={t("notifications.markReadNamed", { title })}
          onClick={() => onMarkRead(notification.id)}
        >
          {t("notifications.markRead")}
        </Button>
      ) : null}
    </li>
  );
}
