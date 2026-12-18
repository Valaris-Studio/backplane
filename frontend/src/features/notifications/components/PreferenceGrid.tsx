// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Check, Minus } from "lucide-react";
import { Toggle } from "@/components/ui/toggle";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { cn } from "@/lib/utils";
import type {
  CategoryChannelMap,
  NotificationCategory,
} from "../api/notifications-api";
import {
  CATEGORY_ORDER,
  RESERVED_CATEGORIES,
  channelLabel,
} from "../utils/prefs-taxonomy";

interface PreferenceGridProps {
  /** Backend-resolved on/off per (category, channel); already folds muted. */
  effective: CategoryChannelMap;
  /** Channel keys from the capability endpoint (one column each). */
  channels: string[];
  /** Toggling writes a sparse override: category_overrides[cat][channel]=value. */
  onToggle: (
    category: NotificationCategory,
    channel: string,
    value: boolean,
  ) => void;
  /** Muted or saving: the whole grid dims and stops accepting input. */
  disabled?: boolean;
}

export function PreferenceGrid({
  effective,
  channels,
  onToggle,
  disabled,
}: PreferenceGridProps) {
  const { t } = useTranslation();

  return (
    <div
      className={cn(
        "overflow-x-auto",
        disabled && "pointer-events-none opacity-50",
      )}
      aria-disabled={disabled || undefined}
    >
      <table className="w-full border-collapse text-body">
        <thead>
          <tr className="border-b border-rule-strong">
            <th
              scope="col"
              className="py-2 pr-4 text-left text-fine font-semibold text-ink-2"
            >
              {t("notifications.prefs.grid.categoryHeader")}
            </th>
            {channels.map((channel) => (
              <th
                key={channel}
                scope="col"
                className="w-24 px-3 py-2 text-center text-fine font-semibold text-ink-2"
              >
                {channelLabel(channel, t)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {CATEGORY_ORDER.map((category) => {
            const reserved = RESERVED_CATEGORIES.has(category);
            const row = effective[category] ?? {};
            return (
              <tr
                key={category}
                className="border-b border-border transition-colors duration-150 ease-out hover:bg-surface-1"
              >
                <th
                  scope="row"
                  className="py-1 pr-4 text-left align-middle font-normal text-foreground"
                >
                  <span className="flex flex-wrap items-center gap-x-2">
                    {t(`notifications.prefs.category.${category}`)}
                    {reserved ? (
                      <RichTooltip
                        summary={t("notifications.prefs.comingSoon.help")}
                        side="right"
                      >
                        <span className="text-fine font-medium text-ink-2">
                          {t("notifications.prefs.comingSoon.label")}
                        </span>
                      </RichTooltip>
                    ) : null}
                  </span>
                </th>
                {channels.map((channel) => {
                  const on = row[channel] ?? false;
                  return (
                    <td key={channel} className="px-3 py-1 text-center align-middle">
                      {/* On reads by an ink fill and the check, off by the boundary and the dash:
                          never by hue, and no state colour for an ordinary choice. */}
                      <Toggle
                        size="sm"
                        variant="outline"
                        pressed={on}
                        disabled={disabled}
                        onPressedChange={(next) =>
                          onToggle(category, channel, next)
                        }
                        aria-label={t("notifications.prefs.grid.toggleLabel", {
                          category: t(`notifications.prefs.category.${category}`),
                          channel: channelLabel(channel, t),
                        })}
                        className="mx-auto size-[44px] border-control px-0 text-ink-2 sm:h-[32px] sm:w-[40px] data-[state=on]:border-foreground data-[state=on]:bg-foreground data-[state=on]:text-background"
                      >
                        {on ? (
                          <Check aria-hidden className="h-4 w-4" />
                        ) : (
                          <Minus aria-hidden className="h-4 w-4" />
                        )}
                      </Toggle>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
