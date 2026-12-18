// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { ArrowRight, GitMerge } from "lucide-react";
import {
  useCancelMergeQueueEntry,
  useMergeQueue,
  useReEnqueueMergeQueueEntry,
} from "../api/use-merge-queue";
import { MERGE_QUEUE_STALE_THRESHOLD_SECONDS, classifyStaleEntry } from "../utils/staleness";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState } from "@/components/layout/EmptyState";
import {
  Figure,
  Row,
  RowList,
  SectionHeading,
  StatusLabel,
  StatusSentence,
  type LampKind,
  type StatusClause,
} from "@/components/signal";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatExactDateTime, formatWhen } from "@/lib/format";
import type { MergeQueueEntry, MergeQueueState } from "@/types/merge-queue";

// What waits on a person leads (a failed entry to re-enqueue, a conflict, an entry parked until
// someone revives it), then what is moving, then what waits its turn; finished merges close the list.
// NOT the enum's declaration order.
const STATE_ORDER: MergeQueueState[] = [
  "failed",
  "conflict",
  "blocked_pending_consolidation",
  "merging",
  "queued",
  "merged",
];

const STATE_LAMP: Record<MergeQueueState, LampKind> = {
  failed: "failure",
  conflict: "failure",
  blocked_pending_consolidation: "waiting",
  merging: "live",
  queued: "idle",
  merged: "done",
};

// Status sentence clauses, in reading order; merged entries are finished, so they never get a clause.
const CLAUSE_STATES: MergeQueueState[] = [
  "failed",
  "conflict",
  "blocked_pending_consolidation",
  "merging",
  "queued",
];

// The backend accepts 1..720 (30 days); one day is the window an operator
// actually wants when asking "did my card land?" without dragging in history.
export const RECENTLY_MERGED_WINDOW_HOURS = 24;

// Longer than this and the message gets collapsed behind a details toggle:
// merge errors routinely carry whole git stderr dumps.
const INLINE_ERROR_MAX_CHARS = 160;

const ROW_LINK =
  "inline-flex min-h-[44px] items-center whitespace-nowrap rounded-sm text-small font-semibold text-foreground underline decoration-control decoration-1 underline-offset-4 hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

interface EntryRowProps {
  entry: MergeQueueEntry;
  slug: string;
  now: number;
  onReEnqueue: (cardId: string) => void;
  onCancel: (entryId: string) => void;
  actionsDisabled: boolean;
}

function EntryRow({ entry, slug, now, onReEnqueue, onCancel, actionsDisabled }: EntryRowProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const errorId = useId();

  // Measured from first_enqueued_at (the origin staleness also uses), so a retrying entry keeps its
  // age instead of resetting to zero every attempt; enqueued_at is the fallback for older rows.
  const queuedAt = entry.first_enqueued_at ?? entry.enqueued_at;
  const stale = classifyStaleEntry(entry, now);
  const error = entry.error_message ?? "";
  const isLongError = error.length > INLINE_ERROR_MAX_CHARS;
  const branch = entry.pr_branch;

  return (
    <Row data-testid={`merge-queue-entry-${entry.id}`} data-stale={stale ?? undefined}>
      <div className="grid gap-y-2 py-2.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <StatusLabel kind={STATE_LAMP[entry.state]} className="text-small">
            {t(`mergeQueue.state.${entry.state}`)}
          </StatusLabel>

          {stale && (
            <span title={t(`mergeQueue.stale.${stale}Hint`)}>
              <StatusLabel kind="overdue" className="text-small">
                {t(`mergeQueue.stale.${stale}`)}
              </StatusLabel>
            </span>
          )}

          <span className="flex min-w-0 items-center gap-1.5 font-data text-figure">
            <span className="break-all text-foreground">{entry.pr_branch}</span>
            <ArrowRight className="size-3 shrink-0 text-muted-foreground" aria-hidden />
            <span className="break-all text-ink-2">{entry.integration_branch}</span>
          </span>

          <span className="flex items-center gap-3 text-small text-ink-2 sm:ml-auto">
            <time dateTime={queuedAt} title={formatExactDateTime(queuedAt)} className="tabular-nums">
              <span>{t("mergeQueue.queuedWhen", { when: formatWhen(queuedAt, { now }) })}</span>
              <span className="sr-only">{formatExactDateTime(queuedAt)}</span>
            </time>
            <span title={t("mergeQueue.attempts")}>
              {t("mergeQueue.attemptsShort")} <Figure className="text-foreground">{entry.attempt_count}</Figure>
            </span>
          </span>

          <span className="flex flex-wrap items-center gap-x-4">
            <Link
              to={`/${slug}/boards/${entry.card_id}`}
              aria-label={t("mergeQueue.viewCardNamed", { branch })}
              className={ROW_LINK}
            >
              {t("mergeQueue.viewCard")}
            </Link>

            {entry.pr_url && (
              <a
                href={entry.pr_url}
                target="_blank"
                rel="noreferrer"
                aria-label={t("mergeQueue.viewPrNamed", { branch })}
                className={ROW_LINK}
              >
                {t("mergeQueue.viewPr")}
              </a>
            )}

            {entry.state === "failed" && (
              <Button
                size="sm"
                variant="outline"
                disabled={actionsDisabled}
                aria-label={t("mergeQueue.actions.reEnqueueNamed", { branch })}
                onClick={() => onReEnqueue(entry.card_id)}
              >
                {t("mergeQueue.actions.reEnqueue")}
              </Button>
            )}
            {entry.state === "queued" && (
              <Button
                size="sm"
                variant="ghost"
                disabled={actionsDisabled}
                aria-label={t("mergeQueue.actions.cancelNamed", { branch })}
                onClick={() => onCancel(entry.id)}
              >
                {t("mergeQueue.actions.cancel")}
              </Button>
            )}
          </span>
        </div>

        {error &&
          (isLongError ? (
            <div>
              <Button
                size="sm"
                variant="ghost"
                className="h-auto min-h-[30px] px-0 text-small"
                aria-expanded={expanded}
                aria-controls={errorId}
                aria-label={t(expanded ? "mergeQueue.hideDetailsNamed" : "mergeQueue.showDetailsNamed", {
                  branch,
                })}
                onClick={() => setExpanded((v) => !v)}
              >
                {expanded ? t("mergeQueue.hideDetails") : t("mergeQueue.showDetails")}
              </Button>
              {expanded && (
                <pre
                  id={errorId}
                  className="mt-1 max-h-80 overflow-auto whitespace-pre-wrap break-all rounded-sm bg-surface-1 p-3 font-mono text-xs text-ink-2"
                >
                  {error}
                </pre>
              )}
            </div>
          ) : (
            <p className="break-all font-mono text-xs text-ink-2">{error}</p>
          ))}
      </div>
    </Row>
  );
}

function QueueLoading() {
  return (
    <div aria-busy="true" className="grid">
      {[0, 1, 2].map((index) => (
        <div key={index} className="space-y-2 border-b border-border py-3">
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-3 w-1/3" />
        </div>
      ))}
    </div>
  );
}

function focusGroup(state: MergeQueueState) {
  const group = document.getElementById(`merge-queue-group-${state}`);
  if (!group) return;
  group.scrollIntoView?.({ block: "start" });
  group.focus({ preventScroll: true });
}

interface MergeQueuePanelProps {
  slug: string;
}

export function MergeQueuePanel({ slug }: MergeQueuePanelProps) {
  const { t } = useTranslation();
  const [showRecentlyMerged, setShowRecentlyMerged] = useState(false);
  const { data, isLoading, isError } = useMergeQueue(
    slug,
    showRecentlyMerged ? RECENTLY_MERGED_WINDOW_HOURS : undefined,
  );
  const reEnqueue = useReEnqueueMergeQueueEntry(slug);
  const cancel = useCancelMergeQueueEntry(slug);

  const entries = useMemo(() => data ?? [], [data]);

  // One timestamp per render keeps every row's age computed against the same
  // instant instead of drifting across the list.
  const now = Date.now();

  const grouped = useMemo(
    () =>
      STATE_ORDER.map((state) => ({
        state,
        entries: entries.filter((entry) => entry.state === state),
      })).filter((group) => group.entries.length > 0),
    [entries],
  );

  // A wedged queue is the one thing an operator must not have to scroll for:
  // the per-row labels are the detail, this is the "is anything stuck" answer.
  const staleCount = entries.filter((entry) => classifyStaleEntry(entry, now) !== null).length;

  const countByState = (state: MergeQueueState) => entries.filter((entry) => entry.state === state).length;
  const stateClauses: StatusClause[] = CLAUSE_STATES.map((state) => ({
    key: state,
    count: countByState(state),
    kind: STATE_LAMP[state],
    label: t(`mergeQueue.clause.${state}`, { count: countByState(state) }),
    onClick: () => focusGroup(state),
  }));
  // Stuck entries sit inside the queued and merging groups, so this clause names a figure, not a list.
  const stuckClause: StatusClause = {
    key: "stuck",
    count: staleCount,
    kind: "overdue",
    label: t("mergeQueue.clause.stuck", { count: staleCount }),
  };
  const clauses = [...stateClauses.slice(0, 3), stuckClause, ...stateClauses.slice(3)];

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <PageHeader
          title={t("mergeQueue.title")}
          actions={
            <Button
              size="sm"
              variant={showRecentlyMerged ? "surface" : "outline"}
              aria-pressed={showRecentlyMerged}
              className={showRecentlyMerged ? "font-bold" : "font-semibold"}
              onClick={() => setShowRecentlyMerged((shown) => !shown)}
            >
              {t("mergeQueue.actions.showRecentlyMerged", { hours: RECENTLY_MERGED_WINDOW_HOURS })}
            </Button>
          }
        />

        {!isLoading && !isError && grouped.length > 0 && (
          <StatusSentence label={t("mergeQueue.statusLabel")} quiet={t("mergeQueue.emptyHint")} clauses={clauses} />
        )}

        {staleCount > 0 && (
          <p data-testid="merge-queue-stale-banner" role="status" className="text-small text-ink-2">
            {t("mergeQueue.stale.bannerHint", {
              minutes: Math.round(MERGE_QUEUE_STALE_THRESHOLD_SECONDS / 60),
            })}
          </p>
        )}
      </div>

      {isLoading ? (
        <QueueLoading />
      ) : isError ? (
        <EmptyState
          icon={GitMerge}
          title={t("mergeQueue.loadError")}
          description={t("mergeQueue.loadErrorHint")}
        />
      ) : grouped.length === 0 ? (
        <EmptyState
          icon={GitMerge}
          title={t("mergeQueue.empty")}
          description={t("mergeQueue.emptyHint")}
        />
      ) : (
        <div className="space-y-8">
          {grouped.map((group) => (
            <section
              key={group.state}
              id={`merge-queue-group-${group.state}`}
              data-testid={`merge-queue-group-${group.state}`}
              aria-labelledby={`merge-queue-group-${group.state}-title`}
              tabIndex={-1}
              className="scroll-mt-4 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            >
              <SectionHeading
                id={`merge-queue-group-${group.state}-title`}
                title={t(`mergeQueue.state.${group.state}`)}
                count={group.entries.length}
              />
              <RowList role="list">
                {group.entries.map((entry) => (
                  <EntryRow
                    key={entry.id}
                    entry={entry}
                    slug={slug}
                    now={now}
                    onReEnqueue={(card_id) => reEnqueue.mutate({ card_id })}
                    onCancel={(entryId) => cancel.mutate({ entryId })}
                    actionsDisabled={reEnqueue.isPending || cancel.isPending}
                  />
                ))}
              </RowList>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
