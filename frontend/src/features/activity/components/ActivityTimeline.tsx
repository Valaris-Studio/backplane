// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Archive,
  Bot,
  ChevronDown,
  ChevronRight,
  Clock,
  Loader2,
  Link2,
  MoveHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Unlink,
  Upload,
  UserMinus,
  UserPlus,
} from "lucide-react";
import type { TFunction } from "i18next";
import { useActivity } from "../api/use-activity";
import {
  groupActivityStream,
  lastMeaningfulTransition,
  type ActivityStreamItem,
} from "../utils/group-activity-stream";
import { resolveActivityMessage } from "../utils/resolve-activity-message";
import { WhenTime } from "@/features/dashboard/components/WhenTime";
import { ActivityMessage } from "./ActivityMessage";
import { StatusLabel } from "@/components/signal";
import { ContextLink } from "@/components/shared/ContextLink";
import { EmptyState } from "@/components/layout/EmptyState";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { buildEntityLink } from "@/lib/entity-link";
import { formatExactDateTime, formatShortDate, formatTime, formatWhen } from "@/lib/format";
import type { Activity, ActivityAction, ActivityFilters } from "@/types/activity";

interface ActivityTimelineProps {
  slug: string;
  boardId?: string;
  filters?: ActivityFilters;
  /** ISO instant: list what happened before it instead of the newest activity. */
  initialBefore?: string;
}

const actionIcons: Record<ActivityAction, typeof Plus> = {
  created: Plus,
  updated: Pencil,
  deleted: Trash2,
  moved: MoveHorizontal,
  uploaded: Upload,
  archived: Archive,
  added_member: UserPlus,
  removed_member: UserMinus,
  dependency_added: Link2,
  dependency_removed: Unlink,
  dependencies_replaced: RefreshCw,
  task_run: RefreshCw,
};

function timeOnly(dateStr: string): string {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return "";
  return formatTime(d, { hour: "2-digit", minute: "2-digit" });
}

type DateGroup = { label: string; items: ActivityStreamItem[] };

function groupByDate(items: ActivityStreamItem[], t: TFunction): DateGroup[] {
  const groups: DateGroup[] = [];
  const today = new Date().toDateString();
  const yesterday = new Date(Date.now() - 86400000).toDateString();

  const dateOf = (item: ActivityStreamItem) =>
    item.kind === "cycle" ? item.endedAt : item.activity.created_at;

  for (const item of items) {
    const dateStr = new Date(dateOf(item)).toDateString();
    let label: string;
    if (dateStr === today) label = t("activity.today");
    else if (dateStr === yesterday) label = t("activity.yesterday");
    else label = formatShortDate(dateOf(item));

    const lastGroup = groups[groups.length - 1];
    if (lastGroup?.label === label) lastGroup.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
}

export function ActivityTimeline({
  slug,
  boardId,
  filters,
  initialBefore,
}: ActivityTimelineProps) {
  const { t } = useTranslation();
  const { data, isLoading, isFetching, isError, hasNextPage, fetchNextPage, isFetchingNextPage } =
    useActivity(slug, boardId, filters, { initialBefore });
  const sentinelRef = useRef<HTMLDivElement>(null);

  const activities = useMemo(() => data?.pages.flat() ?? [], [data]);
  const query = JSON.stringify([filters?.search, filters?.action, filters?.entity_type]);
  const announcedQuery = useRef(query);
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => {
    if (query === announcedQuery.current) return;
    setAnnouncement("");
    if (isFetching || isError) return;
    // The feed is paged. Report only the events currently loaded, once per filter change.
    const timer = setTimeout(() => {
      announcedQuery.current = query;
      setAnnouncement(t("activity.resultCount", { count: activities.length }));
    }, 1100);
    return () => clearTimeout(timer);
  }, [query, isFetching, isError, activities.length, t]);
  const results = <span className="sr-only" role={isLoading ? undefined : "status"}>{announcement}</span>;
  const stream = useMemo(() => groupActivityStream(activities), [activities]);
  // The newest lifecycle transition is the live/historical boundary: anything
  // older than it is settled churn, not an in-flight incident.
  const staleBoundary = useMemo(
    () => lastMeaningfulTransition(activities),
    [activities],
  );
  const dateGroups = useMemo(() => groupByDate(stream, t), [stream, t]);

  // Infinite scroll via IntersectionObserver
  const handleIntersect = useCallback(
    (entries: IntersectionObserverEntry[]) => {
      if (entries[0]?.isIntersecting && hasNextPage && !isFetchingNextPage) {
        fetchNextPage();
      }
    },
    [hasNextPage, isFetchingNextPage, fetchNextPage],
  );

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(handleIntersect, {
      rootMargin: "200px",
    });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [handleIntersect]);

  if (isLoading) {
    return (
      <>
        {results}
        <SkeletonRegion label={t("activity.loading")} className="grid">
          {Array.from({ length: 5 }).map((_, index) => (
            <div key={index} className="grid grid-cols-[76px_minmax(0,1fr)] gap-x-[14px] border-b border-border py-[12px]">
              <Skeleton className="h-[12px] w-[40px] justify-self-end" />
              <div className="grid gap-[8px]">
                <Skeleton className="h-[12px] w-[120px]" />
                <Skeleton className="h-[14px] w-3/4" />
              </div>
            </div>
          ))}
        </SkeletonRegion>
      </>
    );
  }

  if (!activities.length) {
    return (
      <>
        {results}
        <EmptyState
          icon={Clock}
          title={t("dashboard.recentActivity")}
          description={t("activity.empty")}
        />
      </>
    );
  }

  // The stale divider is drawn once, immediately AFTER the boundary transition.
  const boundaryId = staleBoundary?.id;
  let dividerDrawn = false;

  return (
    <>
      {results}
      <div className="grid gap-y-[28px]">
        {dateGroups.map((group) => (
          <section key={group.label}>
            <h2 className="border-b border-rule-strong pb-[8px] font-display text-[15px] leading-[20px] font-semibold text-foreground">
              {group.label}
            </h2>
            <div>
              {group.items.map((item) => {
                const key = item.kind === "cycle" ? item.items[0]!.id : item.activity.id;
                const row =
                  item.kind === "cycle" ? (
                    <CycleRow item={item} t={t} />
                  ) : (
                    <EventRow item={item} t={t} slug={slug} />
                  );

                // Emit the divider right after the boundary transition row.
                const isBoundary =
                  !dividerDrawn &&
                  item.kind === "event" &&
                  item.activity.id === boundaryId;
                if (isBoundary) dividerDrawn = true;

                return (
                  <div key={key}>
                    {row}
                    {isBoundary && hasOlderItems(group, item) ? (
                      <StaleDivider boundary={staleBoundary!} t={t} />
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        ))}

        {/* Sentinel for infinite scroll */}
        <div ref={sentinelRef} className="h-px" />
        {isFetchingNextPage && (
          <div className="flex justify-center py-[12px]">
            <Loader2 className="size-[18px] animate-spin text-muted-foreground" aria-hidden="true" />
          </div>
        )}
      </div>
    </>
  );
}

function hasOlderItems(group: DateGroup, item: ActivityStreamItem): boolean {
  return group.items.indexOf(item) < group.items.length - 1;
}

function StaleDivider({ boundary, t }: { boundary: Activity; t: TFunction }) {
  return (
    <div className="flex items-center gap-[10px] py-[6px]" aria-hidden>
      <div className="h-px flex-1 bg-border" />
      <span className="text-fine text-muted-foreground">
        {t("activity.resolvedBoundary", { time: formatWhen(boundary.created_at) })}
      </span>
      <div className="h-px flex-1 bg-border" />
    </div>
  );
}

function EventRow({
  item,
  t,
  slug,
}: {
  item: Extract<ActivityStreamItem, { kind: "event" }>;
  t: TFunction;
  slug: string;
}) {
  const { activity, isStateTransition } = item;
  const isAgent = !!activity.agent_id;
  const Icon = isAgent ? Bot : actionIcons[activity.action] || Pencil;
  const actorLabel = activity.actor_name || activity.actor_email;
  const entityType = activity.entity_type;
  const supported = entityType === "card" || entityType === "note" || entityType === "resource";
  const destination = supported && activity.action !== "deleted"
    ? buildEntityLink({ type: entityType, id: activity.entity_id, slug, boardId: activity.board_id ?? undefined })
    : null;
  // A row, not a card: the time, then what kind of thing changed and who changed it,
  // then the change itself. State transitions read heavier; edits recede.
  return (
    <div
      data-activity-row
      className="grid grid-cols-[76px_minmax(0,1fr)] gap-x-[14px] border-b border-border py-[10px]"
    >
      <WhenTime
        value={activity.created_at}
        className="pt-px text-right text-small whitespace-nowrap text-muted-foreground tabular-nums"
      />
      <div className="grid min-w-0 gap-[4px]">
        <div className="flex flex-wrap items-center gap-x-[10px] gap-y-[2px] text-fine text-ink-2">
          <span className="inline-flex items-center gap-[6px]">
            <Icon className="size-[13px] shrink-0" aria-hidden="true" />
            {t(`activity.entityTypes.${activity.entity_type}`, { defaultValue: activity.entity_type })}
          </span>
          {isStateTransition && (
            <span className="font-semibold text-foreground">{t("activity.stateChange")}</span>
          )}
          {isAgent && !isStateTransition && <span>{t("activity.agentAction")}</span>}
        </div>
        <p className={cn("text-body text-ink-2", isStateTransition && "font-medium text-foreground")}>
          {actorLabel ? <strong className="font-semibold text-foreground">{actorLabel} </strong> : null}
          {activity.via_api_key ? (
            <span className="text-muted-foreground">
              {t("activity.viaApiKey", { apiKey: activity.via_api_key })}{" "}
            </span>
          ) : null}
          <ActivityMessage
            activity={activity}
            linkObject={
              destination
                ? (text) => (
                    <ContextLink
                      to={destination.href}
                      className="rounded-sm font-semibold text-foreground underline decoration-control decoration-1 underline-offset-4 hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      {text}
                    </ContextLink>
                  )
                : undefined
            }
          />
          {supported && !destination ? (
            <span className="ml-[8px] text-fine font-normal text-muted-foreground">
              {t("navigation.destinationUnavailable")}
            </span>
          ) : null}
        </p>
      </div>
    </div>
  );
}

function CycleRow({
  item,
  t,
}: {
  item: Extract<ActivityStreamItem, { kind: "cycle" }>;
  t: TFunction;
}) {
  const [expanded, setExpanded] = useState(false);
  const Chevron = expanded ? ChevronDown : ChevronRight;

  // A churn cycle still going is live work; a resolved one is done. Lamp and word, no tint.
  return (
    <div data-activity-row className="border-b border-border py-[8px]">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex min-h-[40px] w-full items-center gap-[12px] rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        aria-expanded={expanded}
      >
        <div className="grid min-w-0 flex-1 gap-[2px]">
          <div className="flex flex-wrap items-center gap-x-[12px] gap-y-[2px]">
            <span
              className={cn(
                "text-body font-medium text-foreground",
                item.resolved && "text-ink-2 line-through decoration-1",
              )}
            >
              {t("activity.cycle.title", { count: item.count })}
            </span>
            <StatusLabel kind={item.resolved ? "done" : "live"} className="text-small">
              {item.resolved ? t("activity.cycle.resolved") : t("activity.cycle.live")}
            </StatusLabel>
          </div>
          <p className="text-small text-ink-2">
              {t("activity.cycle.range", {
                start: timeOnly(item.startedAt),
                end: timeOnly(item.endedAt),
              })}
              {item.resolved && item.resolvedBy ? (
                <>
                  {" "}·{" "}
                  {t("activity.cycle.closedBy", {
                    summary: resolveActivityMessage(item.resolvedBy, t),
                  })}
                </>
              ) : null}
          </p>
        </div>

        <Chevron className="size-[16px] shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>

      {expanded && (
        <ul role="list" className="mt-[6px] grid gap-[4px] border-t border-border pt-[8px]">
          {item.items.map((a) => (
            <li
              key={a.id}
              className="flex items-baseline justify-between gap-[12px] text-small text-ink-2"
            >
              <span className="truncate">{resolveActivityMessage(a, t)}</span>
              <span className="shrink-0 tabular-nums">{formatExactDateTime(a.created_at, { seconds: true })}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
