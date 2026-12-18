// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { SectionHeading } from "@/components/signal";
import { ContextLink } from "@/components/shared/ContextLink";
import { ActivityMessage } from "@/features/activity/components/ActivityMessage";
import { buildEntityLink, type EntityType } from "@/lib/entity-link";
import { cn } from "@/lib/utils";
import { useReturnNavigation } from "@/providers/ReturnNavigationProvider";
import type { Activity, ActivityEntityType } from "@/types/activity";
import { INLINE_LINK, TOUCH_TARGET } from "../utils/link-styles";
import { ActivityTypeFilter } from "./ActivityTypeFilter";
import { WhenTime } from "./WhenTime";

const VISIBLE_ENTRIES = 5;
const LINKABLE_TYPES = new Set<EntityType>(["card", "note", "resource"]);

function activityEntityHref(slug: string, activity: Activity): string | null {
  if (activity.action === "deleted" || !activity.entity_id) return null;
  if (!LINKABLE_TYPES.has(activity.entity_type as EntityType)) return null;
  return (
    buildEntityLink({
      slug,
      type: activity.entity_type as EntityType,
      id: activity.entity_id,
      boardId: activity.board_id ?? undefined,
    })?.href ?? null
  );
}

export function RecentActivity({ slug, activities }: { slug: string; activities: Activity[] }) {
  const { t } = useTranslation();
  const headingId = useId();
  const location = useLocation();
  const returnNavigation = useReturnNavigation();

  // Chips offer only the types the feed contains, so a selection can never empty the
  // list; a type that drops out on refetch takes its stale selection with it.
  const feedEntityTypes = useMemo(
    () => Array.from(new Set(activities.map((activity) => activity.entity_type))),
    [activities],
  );
  const filterViewKey = `dashboard-activity-type:${slug}`;
  const [typeFilter, setTypeFilterState] = useState<ActivityEntityType | null>(
    () => returnNavigation?.readView<ActivityEntityType | null>(filterViewKey) ?? null,
  );
  // A history entry restores the filter it was left with, on Back and on a contextual return.
  const filterEntryRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    const entryIdentity = `${location.key}:${filterViewKey}`;
    if (filterEntryRef.current === entryIdentity) return;
    filterEntryRef.current = entryIdentity;
    setTypeFilterState(returnNavigation?.readView<ActivityEntityType | null>(filterViewKey) ?? null);
  }, [location.key, returnNavigation, filterViewKey]);
  const setTypeFilter = useCallback(
    (next: ActivityEntityType | null) => {
      returnNavigation?.writeView(filterViewKey, next);
      setTypeFilterState(next);
    },
    [returnNavigation, filterViewKey],
  );
  const effectiveFilter = typeFilter && feedEntityTypes.includes(typeFilter) ? typeFilter : null;
  // Filter before the slice, or an older match beyond the window could never surface.
  const visibleActivity = activities
    .filter((activity) => !effectiveFilter || activity.entity_type === effectiveFilter)
    .slice(0, VISIBLE_ENTRIES);

  return (
    <section data-testid="recent-activity-card" aria-labelledby={headingId} className="min-w-0">
      <SectionHeading id={headingId} title={t("dashboard.recentActivity")} />
      {/* Its own row under the heading: beside it, in the side column, the chips wrapped. */}
      <div className="pt-[8px] empty:hidden">
        <ActivityTypeFilter entityTypes={feedEntityTypes} selected={effectiveFilter} onSelect={setTypeFilter} />
      </div>
      {visibleActivity.length ? (
        <ol role="list">
          {visibleActivity.map((activity) => (
            <ActivityEntry key={activity.id} slug={slug} activity={activity} />
          ))}
        </ol>
      ) : (
        <p className="py-[12px] text-body text-ink-2">{t("activity.empty")}</p>
      )}
      <p className="pt-[12px]">
        <Link to={`/${slug}/history`} className={cn(INLINE_LINK, TOUCH_TARGET, "text-small text-ink-2")}>
          {t("dashboard.viewAllHistory")}
        </Link>
      </p>
    </section>
  );
}

function ActivityEntry({ slug, activity }: { slug: string; activity: Activity }) {
  const { t } = useTranslation();
  const href = activityEntityHref(slug, activity);
  const actor = activity.actor_name || activity.actor_email;
  const linkClass =
    "rounded-sm font-semibold text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [overflow-wrap:anywhere]";

  return (
    <li
      id={`dashboard-activity-${activity.id}`}
      data-return-anchor={`dashboard-activity-${activity.id}`}
      data-activity-id={activity.id}
      className="grid grid-cols-[72px_minmax(0,1fr)] gap-x-[12px] border-b border-border py-[10px]"
    >
      <WhenTime
        value={activity.created_at}
        className="text-right text-small whitespace-nowrap text-muted-foreground tabular-nums"
      />
      <p className="text-body text-ink-2">
        {actor && <strong className="font-semibold text-foreground">{actor}</strong>}
        {actor && " "}
        <ActivityMessage
          activity={activity}
          linkObject={
            href
              ? (text) => (
                  <ContextLink id={`dashboard-activity-link-${activity.id}`} to={href} className={linkClass}>
                    {text}
                  </ContextLink>
                )
              : undefined
          }
        />
        {!href && LINKABLE_TYPES.has(activity.entity_type as EntityType) && (
          <span className="ml-[8px] text-fine text-muted-foreground">{t("navigation.destinationUnavailable")}</span>
        )}
      </p>
    </li>
  );
}
