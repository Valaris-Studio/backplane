// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Bell, BellOff } from "lucide-react";
import { Toggle } from "@/components/ui/toggle";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { SettingsSection } from "@/features/settings/components/SettingsSection";
import {
  useNotificationChannels,
  useNotificationPreferences,
  useUpdateNotificationPreferences,
} from "../api/use-notifications";
import type {
  NotificationCategory,
  NotificationPreferences as Prefs,
  RelevanceScope,
} from "../api/notifications-api";
import {
  predictMute,
  predictScope,
  predictToggle,
} from "../utils/prefs-mutations";
import { RelevanceSelector } from "./RelevanceSelector";
import { PreferenceGrid } from "./PreferenceGrid";
import { BrowserNotificationToggle } from "./BrowserNotificationToggle";

interface NotificationPreferencesProps {
  slug: string;
}

export function NotificationPreferences({ slug }: NotificationPreferencesProps) {
  const { t } = useTranslation();
  const prefsQuery = useNotificationPreferences(slug);
  const channelsQuery = useNotificationChannels();
  const update = useUpdateNotificationPreferences(slug);

  const prefs = prefsQuery.data;
  const channels = channelsQuery.data;
  const isLoading = prefsQuery.isLoading || channelsQuery.isLoading;

  // One save path for every knob: apply the optimistic prediction, fire the PUT
  // with the minimal patch, and surface a quiet "Saved"/error toast on settle.
  function save(patch: Partial<Prefs>, optimistic: Prefs) {
    update.mutate(
      { patch, optimistic },
      {
        onSuccess: () => toast.success(t("notifications.prefs.saved")),
        onError: () => toast.error(t("notifications.prefs.saveError")),
      },
    );
  }

  function handleScopeChange(scope: RelevanceScope) {
    if (!prefs || scope === prefs.relevance_scope) return;
    save({ relevance_scope: scope }, predictScope(prefs, scope));
  }

  function handleMuteChange(muted: boolean) {
    if (!prefs) return;
    save({ muted }, predictMute(prefs, muted));
  }

  function handleToggle(
    category: NotificationCategory,
    channel: string,
    value: boolean,
  ) {
    if (!prefs) return;
    const next = predictToggle(prefs, category, channel, value);
    save({ category_overrides: next.category_overrides }, next);
  }

  return (
    <SettingsSection
      id="notifications"
      title={t("notifications.prefs.section.title")}
      description={t("notifications.prefs.section.description")}
    >
      <div className="space-y-6">
        {isLoading || !prefs || !channels ? (
          <PreferencesSkeleton />
        ) : (
          <>
            <BrowserNotificationToggle />

            <Separator />

            <RelevanceSelector
              value={prefs.relevance_scope}
              onChange={handleScopeChange}
            />

            <Separator />

            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
              <div className="min-w-0 flex-[1_1_16rem] space-y-1">
                <span className="text-body font-semibold text-foreground">
                  {t("notifications.prefs.mute.label")}
                </span>
                <p className="text-small text-ink-2">
                  {prefs.muted
                    ? t("notifications.prefs.mute.active")
                    : t("notifications.prefs.mute.help")}
                </p>
              </div>
              {/* Muting is a choice, not a failure: pressed reads by boundary, fill and weight. */}
              <Toggle
                variant="outline"
                size="sm"
                pressed={prefs.muted}
                onPressedChange={handleMuteChange}
                aria-label={t("notifications.prefs.mute.label")}
                className="min-h-[44px] shrink-0 gap-1.5 sm:min-h-[36px] data-[state=on]:border-control data-[state=on]:bg-surface-2 data-[state=on]:font-bold data-[state=on]:text-foreground"
              >
                {prefs.muted ? (
                  <BellOff aria-hidden className="h-4 w-4" />
                ) : (
                  <Bell aria-hidden className="h-4 w-4" />
                )}
                {t("notifications.prefs.mute.label")}
              </Toggle>
            </div>

            <Separator />

            <div className="space-y-3">
              <div className="space-y-1">
                <h3 className="text-body font-semibold text-foreground">
                  {t("notifications.prefs.grid.title")}
                </h3>
                <p className="text-small text-ink-2">
                  {t("notifications.prefs.grid.description")}
                </p>
              </div>
              <PreferenceGrid
                effective={prefs.effective}
                channels={channels}
                onToggle={handleToggle}
                disabled={prefs.muted}
              />
            </div>
          </>
        )}
      </div>
    </SettingsSection>
  );
}

function PreferencesSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div className="space-y-2">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-[40px] w-full" />
      </div>
      <Separator />
      <div className="space-y-3">
        <Skeleton className="h-4 w-32" />
        <div className="border-t border-border">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="flex min-h-[40px] items-center justify-between gap-4 border-b border-border"
            >
              <Skeleton className="h-4 w-44" />
              <Skeleton className="h-[24px] w-[24px]" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
