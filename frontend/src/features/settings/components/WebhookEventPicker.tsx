// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWebhookEvents } from "@/features/settings/api/use-webhooks";

const signalKeys: Record<string, string> = {
  "approval.created": "approvalCreated",
  "approval.updated": "approvalUpdated",
  "execution.started": "executionStarted",
  "execution.completed": "executionCompleted",
  "agent.status_changed": "runnerStatus",
  "config.changed": "configChanged",
  "cost.threshold_crossed": "costThreshold",
};

interface EventPickerProps {
  slug: string;
  selected: string[];
  existing?: string[];
  onChange: (events: string[]) => void;
}

export function WebhookEventPicker({ slug, selected, existing = [], onChange }: EventPickerProps) {
  const { t } = useTranslation();
  const catalog = useWebhookEvents(slug);
  const groups = new Map<string, string[]>();
  const other = [];
  for (const event of new Set([...(catalog.data ?? []), ...existing])) {
    if (event.startsWith("activity.")) {
      const entity = event.split(".")[1]!;
      if (!groups.has(entity)) groups.set(entity, []);
      groups.get(entity)!.push(event);
    } else if (!signalKeys[event]) {
      other.push(event);
    }
  }

  function option(event: string, label: string) {
    return (
      <label
        key={event}
        className="flex min-w-0 cursor-pointer items-start gap-2.5 py-1.5 text-body font-medium wrap-anywhere"
      >
        <input
          type="checkbox"
          className="mt-0.5 size-4 shrink-0 accent-primary focus-visible:outline-ring"
          checked={selected.includes(event)}
          onChange={(input) =>
            onChange(input.target.checked ? [...selected, event] : selected.filter((key) => key !== event))
          }
        />
        {label}
      </label>
    );
  }

  return (
    <fieldset className="space-y-2 border-t border-border/70 pt-4">
      <legend className="float-left mb-2 flex w-full items-baseline justify-between gap-3 text-body font-semibold">
        {t("webhooks.events")}
        <span className="text-xs font-normal text-muted-foreground">
          {t("webhooks.selected", { count: selected.length })}
        </span>
      </legend>
      <p className="clear-both text-xs text-muted-foreground">{t("webhooks.eventsHint")}</p>
      {catalog.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-body">
          {t("webhooks.eventsError")}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void catalog.refetch()}
            disabled={catalog.isFetching}
          >
            {t("webhooks.retry")}
          </Button>
        </div>
      ) : null}
      {catalog.isLoading ? (
        <p role="status" className="text-body text-muted-foreground">
          {t("common.loading")}
        </p>
      ) : null}
      <div className="grid sm:grid-cols-2 sm:gap-x-3">
        {Object.entries(signalKeys)
          .filter(([event]) => catalog.data?.includes(event) || selected.includes(event))
          .map(([event, key]) => option(event, t(`webhooks.signals.${key}`)))}
      </div>
      {groups.size > 0 && (
        <details className="group border-t border-border/60">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 py-3 text-body font-medium hover:text-foreground focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
            {t("webhooks.activityEvents")}
            <ChevronDown
              aria-hidden
              className="size-4 shrink-0 text-muted-foreground group-open:rotate-180"
            />
          </summary>
          <div className="space-y-3 pb-2">
            {Array.from(groups, ([entity, events]) => (
              <fieldset key={entity}>
                <legend className="text-xs font-semibold text-muted-foreground">
                  {t(`activity.entityTypes.${entity}`, { defaultValue: entity })}
                </legend>
                <div className="grid sm:grid-cols-2 sm:gap-x-3">
                  {events.map((event) =>
                    option(event, t(`activity.actions.${event.split(".").at(-1)}`, { defaultValue: event })),
                  )}
                </div>
              </fieldset>
            ))}
          </div>
        </details>
      )}
      {other.length > 0 && (
        <fieldset className="border-t border-border/60 pt-2">
          <legend className="text-xs font-medium text-muted-foreground">{t("webhooks.otherEvents")}</legend>
          {other.map((event) => option(event, event))}
        </fieldset>
      )}
    </fieldset>
  );
}
