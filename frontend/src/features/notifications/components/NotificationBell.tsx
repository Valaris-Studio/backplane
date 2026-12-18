// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Bell } from "lucide-react";
import { Figure } from "@/components/signal";
import { shellUtilityClass } from "@/components/layout/shell-utility";
import {
  useNotificationLiveSync,
  useUnreadCount,
} from "../api/use-notifications";
import { NotificationInbox } from "./NotificationInbox";

interface NotificationBellProps {
  /** Current route's workspace slug; scopes the badge to that workspace. */
  slug?: string;
}

const MAX_BADGE = 99;

// The count is a figure beside the bell, in ink: arrivals change the number, never move it.
export function NotificationBell({ slug }: NotificationBellProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  // The bell shows the CURRENT workspace's unread (the badge follows the route).
  useNotificationLiveSync(slug);
  const { data: count = 0 } = useUnreadCount(slug);
  const display = count > MAX_BADGE ? `${MAX_BADGE}+` : String(count);

  return (
    <>
      <button
        type="button"
        className={shellUtilityClass}
        onClick={() => setOpen(true)}
        aria-label={t("notifications.bellAria", { count })}
      >
        <Bell aria-hidden />
        {count > 0 ? <Figure className="text-xs font-bold text-foreground">{display}</Figure> : null}
      </button>

      <NotificationInbox open={open} onOpenChange={setOpen} currentSlug={slug} />
    </>
  );
}
