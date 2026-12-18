// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId } from "react";
import { useTranslation } from "react-i18next";
import { BellRing } from "lucide-react";
import { Lamp } from "@/components/signal";
import { Toggle } from "@/components/ui/toggle";
import { useBrowserNotifications } from "../hooks/use-browser-notifications";

/**
 * Device-local "Browser notifications" opt-in. Flipping ON triggers the OS
 * permission prompt (the toggle click is the required user gesture). Surfaces
 * the three states a user can be in: unsupported, blocked (denied: it cannot be
 * re-prompted and needs site settings), or available. Independent of the
 * server-side per-user prefs below it (those gate which categories generate a
 * notification; this governs OS-level delivery on this machine only).
 */
export function BrowserNotificationToggle() {
  const { t } = useTranslation();
  const { permission, enabled, supported, setEnabled } =
    useBrowserNotifications();
  const stateSentenceId = useId();

  if (!supported) {
    return (
      <p className="flex items-start gap-2.5 text-small text-ink-2">
        <Lamp kind="idle" className="mt-[0.3em]" />
        <span>{t("notifications.browser.unsupported")}</span>
      </p>
    );
  }

  // Blocked waits on the person: only their browser's site settings can lift it.
  const blocked = permission === "denied";

  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0 flex-[1_1_16rem] space-y-1">
        <span className="text-body font-semibold text-foreground">
          {t("notifications.browser.label")}
        </span>
        {blocked ? (
          <p className="flex items-start gap-2 text-small text-ink-2">
            <Lamp kind="waiting" className="mt-[0.3em]" />
            <span id={stateSentenceId}>{t("notifications.browser.blocked")}</span>
          </p>
        ) : (
          <p id={stateSentenceId} className="text-small text-ink-2">
            {t("notifications.browser.help")}
          </p>
        )}
      </div>
      <Toggle
        variant="outline"
        size="sm"
        pressed={enabled}
        disabled={blocked}
        onPressedChange={(next) => {
          void setEnabled(next);
        }}
        aria-label={t("notifications.browser.label")}
        // A disabled switch reads faint, so the words beside it say why.
        aria-describedby={stateSentenceId}
        className="min-h-[44px] shrink-0 gap-1.5 sm:min-h-[36px] data-[state=on]:border-control data-[state=on]:bg-surface-2 data-[state=on]:font-bold data-[state=on]:text-foreground"
      >
        <BellRing aria-hidden className="h-4 w-4" />
        {t("notifications.browser.label")}
      </Toggle>
    </div>
  );
}
