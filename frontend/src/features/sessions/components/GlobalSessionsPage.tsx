// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigationType } from "react-router-dom";
import { ArrowLeft, BookOpen, ChevronRight, RefreshCw, Search } from "lucide-react";
import { ContextLink } from "@/components/shared/ContextLink";
import { EmptyState } from "@/components/layout/EmptyState";
import { GlobalBar } from "@/components/layout/GlobalBar";
import { MAIN_CONTENT_ID } from "@/components/layout/main-content-id";
import { PageHeader } from "@/components/layout/PageHeader";
import { RowList } from "@/components/signal";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCurrentUser } from "@/features/notifications/api/use-current-user";
import { useWorkspaces } from "@/features/workspaces/api/use-workspaces";
import { useBoards } from "@/features/kanban/api/use-boards";
import type { SessionStatus } from "@/types/agent-session";
import { useCompanionEnabled } from "../api/use-sessions";
import { listInventoryFreshness, OWNER_SESSION_LIST_READING_SLOT, ownerSessionAccessLost, ownerSessionListScope, useOwnerSessionList } from "../api/use-owner-sessions";
import { OWNER_SESSION_STATES, useOwnerSessionFilters } from "../hooks/use-owner-session-filters";
import { useOwnerSessionSnapshot } from "../hooks/use-owner-session-snapshot";
import { projectOwnerSession } from "../owner-session-authority";
import { OwnerSessionRow } from "./OwnerSessionRow";
import { FirstRunState } from "./SessionStates";

const FIELD_CLASSES = "text-small font-semibold text-ink-2";
const BACK_LINK =
  "inline-flex min-h-[44px] items-center gap-2 self-start rounded-sm text-body font-semibold text-ink-2 underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 ease-out hover:text-foreground hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function localDateTime(value: string | undefined) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function GlobalSessionsPage() {
  const { t } = useTranslation();
  const enabled = useCompanionEnabled();
  const location = useLocation();
  const navigationType = useNavigationType();
  const me = useCurrentUser();
  // Membership keeps refreshing even after more pages stop the list's own poll.
  const workspaces = useWorkspaces(enabled === true && me.isSuccess ? listInventoryFreshness : undefined);
  const { query, update, clear, harnessValid } = useOwnerSessionFilters();
  const selectedWorkspace = workspaces.data?.find((workspace) => workspace.id === query.workspace_id);
  const boards = useBoards(selectedWorkspace?.slug ?? "", { enabled: enabled === true && !!selectedWorkspace });
  const list = useOwnerSessionList(
    query, enabled === true && me.isSuccess && workspaces.isSuccess && harnessValid,
    navigationType === "POP" ? location.key : undefined,
  );
  const accessDenied = list.ownerScope === "denied"
    || ownerSessionAccessLost(list.error) || ownerSessionAccessLost(workspaces.error);
  const denied = accessDenied || list.data?.pages.length === 0;
  const workspaceInventory = useMemo(() => workspaces.data ? {
    ids: new Set(workspaces.data.map((workspace) => workspace.id)), updatedAt: workspaces.dataUpdatedAt,
  } : undefined, [workspaces.data, workspaces.dataUpdatedAt]);
  const metadataRequestTimes = useMemo(() => new Map(list.data?.pages.flatMap((page) =>
    page.items.map((session) => [session.id, page.authorizationRequestedAt] as const))), [list.data]);
  const loaded = useMemo(() => {
    if (denied || !enabled) return [];
    const rows = list.data?.pages.flatMap((page) => page.items) ?? [];
    return [...new Map(rows.flatMap((session) => {
      const projected = projectOwnerSession({ session, requestedAt: metadataRequestTimes.get(session.id) ?? 0 }, workspaceInventory);
      return projected ? [[session.id, projected.session] as const] : [];
    })).values()];
  }, [denied, enabled, list.data, metadataRequestTimes, workspaceInventory]);
  const harnesses = [...new Map(loaded.map((session) => [session.harness, session.harness_display_name])).entries()];
  const selectedBoardName = loaded.find((session) => session.board_id === query.board_id)?.board_name;
  const scope = ownerSessionListScope(query, list.ownerScope);
  const snapshot = useOwnerSessionSnapshot(
    scope, loaded, list.data?.pages.length ?? 0,
    enabled === false || denied || (!!list.data?.pages.length && workspaces.data !== undefined),
    {
      ownerId: list.ownerScope,
      viewSlot: OWNER_SESSION_LIST_READING_SLOT,
      complete: !list.hasNextPage,
      denied: denied || enabled === false,
      preserveOrder: list.restorePending && !denied,
      restoredWindow: list.restoredWindow,
      workspaceInventory, metadataRequestTimes,
    },
  );
  // A first arrival staged behind Show latest does not make the list empty.
  const incoming = loaded.some((session) => !snapshot.shown.some((row) => row.id === session.id));
  const loading = enabled === undefined || (enabled && (me.isPending || (me.isSuccess && (workspaces.isPending || (workspaces.isSuccess && harnessValid && list.isPending)))));
  const failed = list.isError || me.isError || workspaces.isError;
  const retrying = list.fetchStatus !== "idle" || me.fetchStatus !== "idle" || workspaces.fetchStatus !== "idle";
  // Neutral failure UI survives reauthorization; session data remains owner-scoped.
  const retryScope = JSON.stringify(query);
  const [failure, setFailure] = useState<{ scope: string; accessDenied: boolean } | null>(null);
  const failedWithoutRows = denied || (failed && !loaded.length);
  useEffect(() => {
    if (failedWithoutRows) setFailure({ scope: retryScope, accessDenied: accessDenied || !failed });
    else if (!retrying) setFailure(null);
  }, [failedWithoutRows, retryScope, accessDenied, failed, retrying]);
  // React Query clears an initial error while retrying; retain its neutral
  // explanation and focus target until this view's request settles.
  const heldFailure = retrying && failure?.scope === retryScope ? failure : null;
  const showFailure = failedWithoutRows || !!heldFailure;
  const shownAccessDenied = heldFailure ? heldFailure.accessDenied : accessDenied || !failed;
  const heading = useRef<HTMLHeadingElement>(null);
  const retryButton = useRef<HTMLButtonElement | null>(null);
  const restoreRetryFocus = useRef<string | null>(null);
  const setRetryButton = useCallback((node: HTMLButtonElement | null) => {
    if (!node && retryButton.current === document.activeElement) restoreRetryFocus.current = retryScope;
    retryButton.current = node;
  }, [retryScope]);
  useLayoutEffect(() => {
    if (restoreRetryFocus.current === retryScope && !showFailure && !loading && enabled && harnessValid) {
      heading.current?.focus({ preventScroll: true });
    }
    restoreRetryFocus.current = null;
  });
  const advancedFiltersSet = !!(query.board_id || query.harness || query.status || query.state?.length || query.linked_only || query.since || !query.root_only);
  const [filtersExpanded, setFiltersExpanded] = useState(advancedFiltersSet);
  const activeFilters = !!(query.q || query.workspace_id || query.board_id || query.harness || query.status || query.state?.length || query.linked_only || query.since || !query.root_only);

  function retry() {
    if (!harnessValid || retrying) return;
    if (me.isError) void me.refetch();
    else if (workspaces.isError) void workspaces.refetch();
    else if (list.restorePending) list.retryRestoration();
    else void list.refetch();
  }

  return (
    <div className="min-h-screen bg-background">
      <GlobalBar />
      <main id={MAIN_CONTENT_ID} tabIndex={-1} className="mx-auto flex w-full max-w-[1200px] min-w-0 flex-col gap-[18px] px-[16px] pt-[30px] pb-[64px] sm:px-[40px] focus:outline-none">
        {/* The return link is one of the head's actions, so the title sits where other global titles do. */}
        <PageHeader
          title={t("sessions.discovery.allSessions")}
          titleRef={heading}
          actions={<ContextLink to="/" className={BACK_LINK}><ArrowLeft className="size-4" aria-hidden />{t("sessions.discovery.backHome")}</ContextLink>}
        />
        {enabled ? <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="relative min-w-[192px] flex-1"><Search className="pointer-events-none absolute left-[10px] top-1/2 size-[16px] -translate-y-1/2 text-ink-2" aria-hidden /><Input id="owner-session-search" value={query.q ?? ""} maxLength={100} onChange={(event) => update({ q: event.target.value })} aria-label={t("sessions.filters.search")} placeholder={t("sessions.filters.searchPlaceholder")} className="pl-9" /></div>
            <div className="grid min-w-[176px] gap-[6px]"><label htmlFor="owner-workspace-filter" className={FIELD_CLASSES}>{t("sessions.discovery.workspace")}</label><Select value={query.workspace_id ?? ""} onValueChange={(value) => update({ workspace_id: value || undefined, board_id: undefined })}><SelectTrigger id="owner-workspace-filter"><SelectValue placeholder={t("sessions.discovery.allWorkspaces")}>{query.workspace_id ? selectedWorkspace?.name ?? t("sessions.discovery.workspaceUnavailable") : undefined}</SelectValue></SelectTrigger><SelectContent><SelectItem value="">{t("sessions.discovery.allWorkspaces")}</SelectItem>{workspaces.data?.map((workspace) => <SelectItem key={workspace.id} value={workspace.id}>{workspace.name}</SelectItem>)}</SelectContent></Select></div>
            <div className="grid min-w-[144px] gap-[6px]"><label htmlFor="owner-sort-filter" className={FIELD_CLASSES}>{t("sessions.filters.sort")}</label><Select value={query.sort ?? "recent"} onValueChange={(value) => update({ sort: value === "started" ? "started" : "recent" })}><SelectTrigger id="owner-sort-filter"><SelectValue /></SelectTrigger><SelectContent>{(["recent", "started"] as const).map((sort) => <SelectItem key={sort} value={sort}>{t(`sessions.filters.sorts.${sort}`)}</SelectItem>)}</SelectContent></Select></div>
          </div>
          {/* `flex` on the summary removes the native marker, so the chevron and aria-expanded say it opens. */}
          <details open={advancedFiltersSet} onToggle={(event) => setFiltersExpanded(event.currentTarget.open)} className="group">
            <summary aria-expanded={filtersExpanded} className="flex min-h-[44px] cursor-pointer items-center gap-[6px] rounded-sm text-body font-semibold text-ink-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><ChevronRight aria-hidden className="size-[16px] shrink-0 transition-transform duration-150 ease-out group-open:rotate-90 motion-reduce:transition-none" />{t("sessions.filters.label")}</summary>
            <div className="grid gap-4 pt-1 pb-3">
              {query.board_id && !selectedWorkspace ? <p className="text-body text-ink-2">{t("sessions.discovery.board")}: {selectedBoardName ?? t("sessions.discovery.boardUnavailable")}</p> : null}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {selectedWorkspace ? <div className="grid gap-1.5"><label htmlFor="owner-board-filter" className={FIELD_CLASSES}>{t("sessions.discovery.board")}</label><Select value={query.board_id ?? ""} onValueChange={(value) => update({ board_id: value || undefined })}><SelectTrigger id="owner-board-filter"><SelectValue placeholder={t("sessions.discovery.allBoards")}>{query.board_id ? boards.data?.find((board) => board.id === query.board_id)?.name ?? t("sessions.discovery.boardUnavailable") : undefined}</SelectValue></SelectTrigger><SelectContent><SelectItem value="">{t("sessions.discovery.allBoards")}</SelectItem>{boards.data?.map((board) => <SelectItem key={board.id} value={board.id}>{board.name}</SelectItem>)}</SelectContent></Select></div> : null}
                <div className="grid gap-1.5">
                  <label htmlFor="owner-harness-filter" className={FIELD_CLASSES}>{t("sessions.discovery.harness")}</label>
                  <Input id="owner-harness-filter" list="owner-harness-options" value={query.harness ?? ""} placeholder={t("sessions.discovery.allHarnesses")} onChange={(event) => update({ harness: event.target.value || undefined })} aria-invalid={!harnessValid || undefined} aria-describedby={!harnessValid ? "owner-harness-format" : undefined} />
                  <datalist id="owner-harness-options">{harnesses.map(([harness, name]) => <option key={harness} value={harness}>{name}</option>)}</datalist>
                  {!harnessValid ? <p id="owner-harness-format" className="text-fine text-failure">{t("sessions.discovery.harnessFormat")}</p> : null}
                </div>
                <div className="grid gap-1.5"><label htmlFor="owner-status-filter" className={FIELD_CLASSES}>{t("sessions.discovery.status")}</label><Select value={query.status ?? ""} onValueChange={(value) => update({ status: (value || undefined) as SessionStatus | undefined })}><SelectTrigger id="owner-status-filter"><SelectValue placeholder={t("sessions.discovery.allStatuses")} /></SelectTrigger><SelectContent><SelectItem value="">{t("sessions.discovery.allStatuses")}</SelectItem>{(["active", "idle", "ended"] as const).map((status) => <SelectItem key={status} value={status}>{t(`sessions.states.${status}`)}</SelectItem>)}</SelectContent></Select></div>
                <div className="grid gap-1.5"><label htmlFor="owner-since-filter" className={FIELD_CLASSES}>{t("sessions.discovery.since")}</label><Input id="owner-since-filter" type="datetime-local" value={localDateTime(query.since)} onChange={(event) => update({ since: event.target.value ? new Date(event.target.value).toISOString() : undefined })} /></div>
              </div>
              <fieldset className="grid gap-2"><legend className={FIELD_CLASSES}>{t("sessions.filters.state")}</legend><div className="flex flex-wrap gap-x-4 gap-y-2">{OWNER_SESSION_STATES.map((state) => <label key={state} className="flex min-h-[32px] items-center gap-[8px] text-body pointer-coarse:min-h-[44px]"><input type="checkbox" checked={query.state?.includes(state) ?? false} onChange={(event) => update({ state: event.target.checked ? [...(query.state ?? []), state] : query.state?.filter((value) => value !== state) })} className="size-[16px] accent-primary" />{t(`sessions.states.${state}`)}</label>)}</div></fieldset>
              <div className="flex flex-wrap gap-x-4 gap-y-2"><label className="flex min-h-[32px] items-center gap-[8px] text-body pointer-coarse:min-h-[44px]"><input type="checkbox" checked={!!query.linked_only} onChange={(event) => update({ linked_only: event.target.checked || undefined })} className="size-[16px] accent-primary" />{t("sessions.filters.linkedOnly")}</label><label className="flex min-h-[32px] items-center gap-[8px] text-body pointer-coarse:min-h-[44px]"><input type="checkbox" checked={!query.root_only} onChange={(event) => update({ root_only: !event.target.checked })} className="size-[16px] accent-primary" />{t("sessions.filters.showSubagents")}</label></div>
            </div>
          </details>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {activeFilters ? <Button variant="ghost" size="sm" onClick={clear}>{t("sessions.discovery.clearFilters")}</Button> : <span />}
            <div className="flex items-center gap-2">{snapshot.refreshAvailable ? <span role="status" className="text-fine text-ink-2">{t("sessions.discovery.refreshAvailable")}</span> : null}<Button variant="outline" size="sm" disabled={list.isFetching || !harnessValid} onClick={() => snapshot.refreshAvailable ? snapshot.showLatest() : retry()}><RefreshCw aria-hidden className="size-[14px]" />{t(snapshot.refreshAvailable ? "sessions.discovery.showLatest" : "sessions.discovery.refresh")}</Button></div>
          </div>
        </div> : null}
        {list.restorePending && list.isFetching && !denied ? <p role="status" className="text-body text-ink-2">{t("sessions.discovery.restoringPlace")}</p> : null}
        {loading && !heldFailure ? <SkeletonRegion label={t("sessions.loading")} className="grid">{Array.from({ length: 4 }, (_, index) => <div key={index} className="grid gap-[8px] border-b border-border py-[12px]"><Skeleton className="h-[14px] w-2/5" /><Skeleton className="h-[12px] w-1/4" /></div>)}</SkeletonRegion>
          : !enabled ? <EmptyState title={t("sessions.captureOff.title")} description={t("sessions.captureOff.description")}
            action={<Link to="/documentation/environment-variables" className={buttonVariants({ variant: "ghost" })}><BookOpen aria-hidden />{t("sessions.captureOff.docsLink")}</Link>} />
          : !harnessValid ? null
          : showFailure ? <div role="alert" aria-busy={retrying} className="grid justify-items-start gap-3 py-3"><p className="text-body text-ink-2">{t(shownAccessDenied ? "sessions.discovery.accessLost" : "sessions.discovery.loadError")}</p><Button ref={setRetryButton} variant="outline" className="aria-disabled:opacity-45" onClick={retry} aria-disabled={retrying || undefined} aria-busy={retrying || undefined}>{t("sessions.loadError.retry")}</Button></div>
          : <>
            {failed ? <p role="status" className="text-body text-ink-2">{t("sessions.discovery.staleError")}</p> : null}
            {snapshot.hasRetainedMetadata ? <p role="status" className="text-body text-ink-2">{t("sessions.discovery.retainedMetadata")}</p> : null}
            {snapshot.placeUnavailable ? <p role="status" className="text-body text-ink-2">{t("sessions.discovery.placeUnavailable")}</p> : null}
            {snapshot.shown.length ? <RowList role="list" className="border-t border-rule-strong">{snapshot.shown.map((session) => <OwnerSessionRow key={session.id} session={session} />)}</RowList>
              : incoming ? null : activeFilters ? <EmptyState title={t("sessions.noMatch.title")} description={t("sessions.discovery.noMatchBody")}
                action={<Button variant="outline" onClick={clear}>{t("sessions.discovery.clearFilters")}</Button>} />
              : <FirstRunState />}
              <p className="pt-[12px] text-small text-ink-2">{t("sessions.discovery.captureNote")}</p>
            {list.hasNextPage ? <div className="flex justify-center"><Button variant="outline" disabled={list.isFetching || list.restorePending} onClick={() => void list.fetchNextPage()}>{t(list.isFetchingNextPage ? "sessions.list.loadingMore" : "sessions.list.loadMore")}</Button></div> : null}
          </>}
      </main>
    </div>
  );
}
