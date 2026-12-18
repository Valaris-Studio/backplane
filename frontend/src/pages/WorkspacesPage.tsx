// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useLayoutEffect, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp, Plus, RefreshCw } from "lucide-react";
import { Figure } from "@/components/signal";
import { GlobalBar } from "@/components/layout/GlobalBar";
import { MAIN_CONTENT_ID } from "@/components/layout/main-content-id";
import { Button } from "@/components/ui/button";
import { GlobalActivityTrendSection } from "@/features/dashboard/components/GlobalActivityTrendSection";
import { AwaitingMyAnswer } from "@/features/resolution/components/AwaitingMyAnswer";
import { OwnerSessionOverview } from "@/features/sessions/components/OwnerSessionOverview";
import { useWorkspaces } from "@/features/workspaces/api/use-workspaces";
import { CreateWorkspaceDialog } from "@/features/workspaces/components/CreateWorkspaceDialog";
import { WorkspaceDirectoryFilters } from "@/features/workspaces/components/WorkspaceDirectoryFilters";
import { WorkspaceDirectoryTable } from "@/features/workspaces/components/WorkspaceDirectoryTable";
import { WorkspaceSortDropdown } from "@/features/workspaces/components/WorkspaceSortDropdown";
import { sortWorkspaces, useWorkspaceSort } from "@/features/workspaces/hooks/use-workspace-sort";
import {
  countWorkspacesByFilter,
  isWorkspaceDirectoryFilter,
  matchesWorkspaceFilter,
  matchesWorkspaceSearch,
  type WorkspaceDirectoryFilter,
} from "@/features/workspaces/lib/workspace-directory";
import { useReturnNavigation } from "@/providers/ReturnNavigationProvider";
import { PanelLayout, usePanels } from "@/components/layout/PanelLayout";
import { useCurrentUser } from "@/features/notifications/api/use-current-user";
import { privateFreshness, useDecisionRequestOwner } from "@/features/resolution/api";
import { useWorkspaceQuestionCounts } from "@/features/workspaces/api/use-workspace-question-counts";
import { HomeNavigation } from "@/features/workspaces/components/HomeNavigation";
import { WorkspacePreview } from "@/features/workspaces/components/WorkspacePreview";
import type { Workspace } from "@/types/workspace";

const SELECTION_KEY = "home-workspace-selection";
const SCROLL_KEY = "home-directory-scroll";
const QUERY_VIEW_KEY = "home-workspace-query";
const FILTER_VIEW_KEY = "home-workspace-filter";
// Long enough that typing a name is announced once, when the person pauses.
const ANNOUNCE_RESULTS_AFTER_MS = 1400;

const stateTitleClass = "font-display text-[17px] font-semibold leading-[23px] text-foreground";
const stateBodyClass = "mt-[6px] max-w-[44ch] text-body text-ink-2";

export function WorkspacesPage() {
  const panels = usePanels("home");
  const profileOwner = useDecisionRequestOwner();
  const freshness = profileOwner ? privateFreshness : undefined;
  const inventory = useWorkspaces(freshness);
  const { data: workspaces, isLoading, isError, refetch } = inventory;
  const me = useCurrentUser(freshness);
  const owner = me.isFetchedAfterMount && inventory.isSuccess && inventory.isFetchedAfterMount ? profileOwner : null;
  const { counts, loading, failed, retry } = useWorkspaceQuestionCounts(owner, workspaces);
  const [createOpen, setCreateOpen] = useState(false);
  const returnNavigation = useReturnNavigation();
  const [query, setQuery] = useState(() => returnNavigation?.readView<string>(QUERY_VIEW_KEY) ?? "");
  useEffect(() => { returnNavigation?.writeView(QUERY_VIEW_KEY, query); }, [returnNavigation, query]);
  const [filter, setFilter] = useState<WorkspaceDirectoryFilter>(() => {
    const stored = returnNavigation?.readView<unknown>(FILTER_VIEW_KEY);
    return isWorkspaceDirectoryFilter(stored) ? stored : "all";
  });
  useEffect(() => { returnNavigation?.writeView(FILTER_VIEW_KEY, filter); }, [returnNavigation, filter]);
  const [sortMode, setSortMode, sortDirection, toggleSortDirection] = useWorkspaceSort(!!counts);
  const navigate = useNavigate();
  const { t } = useTranslation();
  const now = new Date();

  const searched = useMemo(
    () => (workspaces ?? []).filter((workspace) => matchesWorkspaceSearch(workspace, query)),
    [workspaces, query],
  );
  const filterCounts = countWorkspacesByFilter(searched, now);
  const visible = sortWorkspaces(
    searched.filter((workspace) => matchesWorkspaceFilter(workspace, filter, now)),
    sortMode,
    sortDirection,
    counts,
  );
  // Live counts may change without moving a row under a keyboard user's focus.
  const [focusedOrder, setFocusedOrder] = useState<Map<string, number> | null>(null);
  if (focusedOrder) {
    visible.sort((a, b) => (focusedOrder.get(a.id) ?? Infinity) - (focusedOrder.get(b.id) ?? Infinity));
  }
  const [selection, select] = useState(() => returnNavigation?.readView<string>(SELECTION_KEY));
  const inventoryReady = inventory.isSuccess && (!profileOwner || inventory.isFetchedAfterMount);
  const selected = inventoryReady ? visible.find(w => w.id === selection) : undefined;
  const directory = useRef<HTMLDivElement>(null);
  const summary = useRef<HTMLElement>(null);
  const restoreFocus = useRef<string | null>(null);
  const scrollTop = useRef(returnNavigation?.readView<number>(SCROLL_KEY) ?? 0);
  const mobilePreview = !panels.isDesktop && !!selected;
  useEffect(() => {
    // A filter temporarily hides the preview. Only membership loss removes
    // its identity, and selecting another row replaces it immediately.
    if (inventoryReady && selection && !workspaces?.some(w => w.id === selection)) select(undefined);
    returnNavigation?.writeView(SELECTION_KEY, selection);
  }, [returnNavigation, selection, workspaces, inventoryReady]);

  useLayoutEffect(() => {
    if (isLoading || mobilePreview) return;
    const body = directory.current?.parentElement;
    if (!body) return;
    if (panels.isDesktop) body.scrollTop = scrollTop.current;
    const remember = () => {
      scrollTop.current = panels.isDesktop ? body.scrollTop : window.scrollY;
      returnNavigation?.writeView(SCROLL_KEY, scrollTop.current);
    };
    const target = panels.isDesktop ? body : window;
    target.addEventListener("scroll", remember);
    return () => target.removeEventListener("scroll", remember);
  }, [isLoading, mobilePreview, panels.isDesktop, returnNavigation]);

  useLayoutEffect(() => {
    const body = summary.current?.parentElement;
    if (body) body.scrollTop = 0;
    if (mobilePreview) {
      window.scrollTo(0, 0);
      summary.current?.querySelector("button")?.focus({ preventScroll: true });
    } else if (restoreFocus.current) {
      const id = restoreFocus.current;
      restoreFocus.current = null;
      if (!panels.isDesktop) window.scrollTo(0, scrollTop.current);
      const buttons = directory.current?.querySelectorAll<HTMLButtonElement>("[data-preview]");
      Array.from(buttons ?? []).find(button => button.dataset.preview === id)?.focus({ preventScroll: true });
    }
  }, [selected?.id, mobilePreview, panels.isDesktop]);
  const preview = {
    counts,
    selected: selection,
    show: (workspace: Workspace) => {
      if (!panels.isDesktop) scrollTop.current = window.scrollY;
      select(workspace.id);
      panels.reveal(2);
    },
  };

  const visibleCount = useRef(visible.length);
  visibleCount.current = visible.length;
  const [announcement, setAnnouncement] = useState("");
  const announcedView = useRef(`${query}\n${filter}`);
  useEffect(() => {
    const view = `${query}\n${filter}`;
    if (view === announcedView.current) return;
    announcedView.current = view;
    setAnnouncement("");
    const timer = setTimeout(
      () => setAnnouncement(t("workspaces.directory.resultCount", { count: visibleCount.current })),
      ANNOUNCE_RESULTS_AFTER_MS,
    );
    return () => clearTimeout(timer);
  }, [query, filter, t]);

  const total = workspaces?.length ?? 0;
  // A refresh that fails over a list already shown keeps the list; only a
  // load with nothing to show is reported as a failure.
  const loadFailed = isError && total === 0;
  const hasWorkspaces = total > 0;
  const trimmedQuery = query.trim();
  const filterLabel = t(`workspaces.directory.filters.${filter}`);
  const clearSearchAndFilter = () => {
    setQuery("");
    setFilter("all");
  };
  const directionLabel = t(sortDirection === "asc" ? "workspaces.sort.directionAsc" : "workspaces.sort.directionDesc");
  const tableProps = {
    now,
    preview,
    sortMode,
    sortDirection,
    onSortModeChange: setSortMode,
    onToggleSortDirection: toggleSortDirection,
  };

  const noMatch = (
    <>
      <p className={stateTitleClass}>
        {trimmedQuery
          ? t("workspaces.noMatchTitle", { query: trimmedQuery })
          : t("workspaces.directory.noMatchInFilterTitle", { filter: filterLabel })}
      </p>
      <p className={stateBodyClass}>
        {filter === "all"
          ? t("workspaces.directory.noMatchSearchNote", { count: total })
          : t("workspaces.directory.noMatchFilterNote", { filter: filterLabel, count: total })}
      </p>
      <Button variant="outline" className="mt-[14px]" onClick={clearSearchAndFilter}>
        {filter === "all"
          ? t("workspaces.clearSearch")
          : trimmedQuery
            ? t("workspaces.directory.clearSearchAndFilter")
            : t("workspaces.directory.showAll")}
      </Button>
    </>
  );

  const trend = (
    <GlobalActivityTrendSection panel={{
      expanded: panels.isDesktop && panels.expanded === 2,
      toggle: panels.isDesktop ? () => panels.toggleExpanded(2) : undefined,
    }} />
  );
  const list = (
    <div ref={directory} className="@container mx-auto min-h-full max-w-[1400px] px-[16px] pt-[22px] pb-[40px]">
      <div className="mb-[14px] flex items-center gap-[10px]">
        <h1 className="font-display text-[24px] font-semibold leading-[30px] tracking-[-0.015em] text-balance text-foreground">
          {t("homePanels.title")}
        </h1>
        {hasWorkspaces && (
          <p>
            <span aria-hidden><Figure className="text-[15px] text-ink-2">{total}</Figure></span>
            <span className="sr-only">{t("workspaces.count", { count: total })}</span>
          </p>
        )}
        {hasWorkspaces && (
          <Button onClick={() => setCreateOpen(true)} size="icon" className="ml-auto" aria-label={t("workspaces.newWorkspace")} title={t("workspaces.newWorkspace")}>
            <Plus aria-hidden />
          </Button>
        )}
      </div>
      {!panels.isDesktop && hasWorkspaces && <div className="mb-[18px]">{trend}</div>}
      <p role="status" data-directory-announcer className="sr-only">{announcement}</p>
      {hasWorkspaces && (
        <WorkspaceDirectoryFilters
          query={query}
          onQueryChange={setQuery}
          filter={filter}
          onFilterChange={setFilter}
          filterCounts={filterCounts}
          controls={
            <div className="flex items-center">
              <WorkspaceSortDropdown value={sortMode} onChange={setSortMode} hasCounts={!!counts} />
              <Button variant="ghost" size="icon" onClick={toggleSortDirection} aria-label={directionLabel}
                title={directionLabel} className="w-[28px] shrink-0">
                {sortDirection === "asc" ? <ArrowUp aria-hidden /> : <ArrowDown aria-hidden />}
              </Button>
            </div>
          }
        />
      )}
      {loading && <p role="status" className="mt-[10px] text-small text-ink-2">{t("homePanels.loading")}</p>}
      {failed && (
        <div role="status" className="mt-[10px] flex flex-wrap items-center justify-between text-small text-ink-2">
          {t("homePanels.unavailable")}
          <Button variant="link" size="sm" aria-label={t("homePanels.retry")} onClick={() => void retry()}>
            <RefreshCw aria-hidden />{t("workspaces.directory.retry")}
          </Button>
        </div>
      )}
      <div
        onFocus={event => {
          if (event.target.closest("[data-workspace-row]") && !focusedOrder) {
            setFocusedOrder(new Map(visible.map((w, index) => [w.id, index])));
          }
        }}
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget) || !event.relatedTarget?.closest?.("[data-workspace-row]")) {
            setFocusedOrder(null);
          }
        }}
      >
        <div className="mt-[12px]">
          {isLoading ? (
            <WorkspaceDirectoryTable workspaces={[]} loading {...tableProps} />
          ) : loadFailed ? (
            <div className="border-t border-rule-strong py-[28px]">
              <h2 className={stateTitleClass}>{t("workspaces.directory.loadErrorTitle")}</h2>
              <p className={stateBodyClass}>{t("workspaces.directory.loadErrorBody")}</p>
              <Button className="mt-[14px]" onClick={() => void refetch()}>
                <RefreshCw aria-hidden />
                {t("workspaces.directory.retry")}
              </Button>
            </div>
          ) : !hasWorkspaces ? (
            <div className="border-t border-rule-strong py-[28px]">
              <h2 className={stateTitleClass}>{t("workspaces.directory.empty")}</h2>
              <Button className="mt-[14px]" onClick={() => setCreateOpen(true)}>
                <Plus aria-hidden />
                {t("workspaces.createWorkspace")}
              </Button>
            </div>
          ) : (
            <WorkspaceDirectoryTable workspaces={visible} emptyResult={noMatch} {...tableProps} />
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className={panels.isDesktop ? "flex h-dvh flex-col bg-background" : "min-h-dvh bg-background"}>
      <GlobalBar panelControls={panels.controls} />
      <main ref={panels.containerRef} id={MAIN_CONTENT_ID} tabIndex={-1} data-page-frame className="min-h-0 flex-1 focus:outline-none">
        <PanelLayout panels={panels}>
          {panels.isDesktop ? (
            <HomeNavigation
              compact={panels.compact}
              total={total}
              showDirectory={() => {
                panels.reveal(1);
                requestAnimationFrame(() => directory.current?.querySelector("input")?.focus());
              }}
            />
          ) : null}
          {mobilePreview ? null : list}
          <aside ref={summary} className="min-h-full bg-paper px-[clamp(16px,4.5cqi,48px)] pt-[26px] pb-[44px]">
            {selected ? (
              <WorkspacePreview
                key={selected.id}
                workspace={selected}
                pending={counts?.[selected.slug]}
                owner={owner}
                desktop={panels.isDesktop}
                onBack={() => {
                  restoreFocus.current = selected.id;
                  panels.reveal(1);
                  select(undefined);
                }}
              />
            ) : (
              <div className="grid min-w-0 grid-cols-1 gap-[30px]">
                {panels.isDesktop && (isLoading || hasWorkspaces) && trend}
                <div className="grid min-w-0 grid-cols-1 gap-[28px] @[880px]:grid-cols-2">
                  <AwaitingMyAnswer />
                  <OwnerSessionOverview />
                </div>
              </div>
            )}
          </aside>
        </PanelLayout>
        <CreateWorkspaceDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          onCreated={(slug) => navigate("/" + slug)}
        />
      </main>
    </div>
  );
}
