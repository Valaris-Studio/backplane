// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { AlertTriangle, Eye, Pause, Play, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { shellUtilityClass } from "@/components/layout/shell-utility";
import { Input } from "@/components/ui/input";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useWebSocket } from "@/hooks/use-websocket";
import { useWorkspaceAdmin } from "@/hooks/useWorkspaceAdmin";
import { EmptyState } from "@/components/layout/EmptyState";
import { formatExactDateTime, formatWhen } from "@/lib/format";
import type { ConnectionStatus } from "@/lib/websocket";
import { cn } from "@/lib/utils";
import {
  OBSERVER_NAMESPACES,
  OBSERVER_WIDE_BUFFER_MAX,
  namespaceOf,
  useObserverEvents,
  type ObserverNamespace,
} from "../hooks/useObserverEvents";
import { ObserverEventRow } from "./ObserverEventRow";

// The observer used to be a free-floating draggable overlay whose x/y lived
// here. It is now docked to the top bar, so any surviving entry is dead weight
// on an operator's machine — evict it once, on mount.
const LEGACY_POSITION_STORAGE_KEY = "observer.position";
const MAX_BADGE = 99;

// With no chip selected, All shows every retained frame. `OTHER_FILTER` is the
// chip for everything outside the four named namespaces — a pseudo-namespace,
// not a bus namespace, hence the sentinel rather than a member of
// OBSERVER_NAMESPACES.
const OTHER_FILTER = "__other__" as const;
type ObserverFilter = ObserverNamespace | typeof OTHER_FILTER;

const ACCEPT_ALL = () => true;
const WILDCARD_PATTERN = "*";

// "connecting"/"connected"/"disconnected" reuse the TopBar indicator's labels;
// only "reconnecting" is Observer-specific, because it means a gap in capture.
const CONNECTION_LABEL_KEYS: Record<ConnectionStatus, string> = {
  connecting: "ui.connection.status.connecting",
  connected: "ui.connection.status.connected",
  reconnecting: "observer.diagnostics.reconnecting",
  disconnected: "ui.connection.status.disconnected",
};

interface ObserverPanelProps {
  slug: string;
}

export function ObserverPanel({ slug }: ObserverPanelProps) {
  const { isAdmin, isLoading, membership, accessLost } = useWorkspaceAdmin(slug);
  // Don't unmount while the admin check resolves — on reload, `useMembers`
  // and `/api/me` both fetch cold, so `isAdmin` is false for a tick and the
  // icon flickers out. Render nothing during load, then decide once.
  if (isLoading) return null;
  if (!isAdmin || accessLost) return null;
  // This gate is UX only. The authoritative one is server-side: the events WS
  // rejects observer-grade subscription patterns (`*`, `agent.*`, `execution.*`,
  // `approval.*`) from non-admins with a `subscription_denied` frame, so hand-
  // opening the socket gains nothing (card 6711c45e, docs/events.md).
  //
  // Keyed by workspace and principal: AppShell stays mounted across cached
  // workspace switches and across a /me change from a session switch in
  // another tab, so without a remount one capture would carry into the next.
  return <ObserverPanelInner key={`${slug}:${membership?.user_id ?? ""}`} slug={slug} />;
}

function ObserverPanelInner({ slug }: { slug: string }) {
  const { t } = useTranslation();
  const { status, deniedPatterns, onHeartbeat } = useWebSocket();
  const [open, setOpen] = useState(false);
  const {
    events,
    paused,
    unreadCount,
    pendingCount,
    evictedCount,
    captureStartedAt,
    interrupted,
    accessRevoked,
    pause,
    resume,
    clear,
  } = useObserverEvents({
    accept: ACCEPT_ALL,
    bufferMax: OBSERVER_WIDE_BUFFER_MAX,
    viewing: open,
  });

  const [activeFilters, setActiveFilters] = useState<Set<ObserverFilter>>(
    new Set(),
  );
  const [search, setSearch] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [lastHeartbeatAt, setLastHeartbeatAt] = useState<number | null>(null);

  // `now` only feeds relative timestamps (visible rows, last ping), and this
  // panel is mounted in the top bar on every authed route — ticking while the
  // sheet is closed re-renders the whole app shell every 5s for nothing.
  useEffect(() => {
    if (!open) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, [open]);

  useEffect(() => {
    if (!open || !onHeartbeat) return;
    return onHeartbeat(setLastHeartbeatAt);
  }, [open, onHeartbeat]);

  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_POSITION_STORAGE_KEY);
    } catch {
      // storage may be disabled — nothing to evict
    }
  }, []);

  const toggleFilter = useCallback((ns: ObserverFilter) => {
    setActiveFilters((prev) => {
      const next = new Set(prev);
      if (next.has(ns)) next.delete(ns);
      else next.add(ns);
      return next;
    });
  }, []);

  const clearFilters = useCallback(() => setActiveFilters(new Set()), []);
  const clearFiltersAndSearch = useCallback(() => {
    clearFilters();
    setSearch("");
  }, [clearFilters]);

  // The chip is derived from traffic actually seen, not a hardcoded list — its
  // whole purpose is surfacing namespaces nobody enumerated in advance.
  const hasOtherTraffic = useMemo(
    () => events.some((e) => namespaceOf(e.event) === null),
    [events],
  );

  const visibleEvents = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return events.filter((e) => {
      const namespaceMatches =
        activeFilters.size === 0 ||
        activeFilters.has(namespaceOf(e.event) ?? OTHER_FILTER);
      if (!namespaceMatches) return false;
      if (!needle) return true;
      return (
        e.event.toLowerCase().includes(needle) ||
        e.event_id.toLowerCase().includes(needle)
      );
    });
  }, [events, activeFilters, search]);

  const showAllChip = activeFilters.size === 0;
  const hasUnread = unreadCount > 0;
  const wildcardDenied = deniedPatterns?.has(WILDCARD_PATTERN) ?? false;
  const heartbeatLabel =
    lastHeartbeatAt === null
      ? t("observer.diagnostics.noPing")
      : t("observer.diagnostics.lastPing", { time: formatWhen(lastHeartbeatAt, { now }) });
  const badgeText =
    unreadCount > MAX_BADGE ? `${MAX_BADGE}+` : String(unreadCount);

  return (
    <>
      <RichTooltip avoidCollisions i18nKey="chrome.observerPanel.intro" side="bottom">
        <button
          type="button"
          data-testid="observer-trigger"
          className={shellUtilityClass}
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-label={t("observer.triggerAria", { count: unreadCount })}
        >
          <Eye aria-hidden />
          {t("observer.title")}
          {/* A quiet diagnostic figure in muted ink: it must not borrow the bell's weight. */}
          {hasUnread ? (
            <span data-testid="observer-unread-badge" className="font-data text-fine text-ink-2">
              {badgeText}
            </span>
          ) : null}
        </button>
      </RichTooltip>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          data-testid="observer-expanded"
          side="right"
          className="w-[min(400px,calc(100vw-32px))] gap-0 p-0"
        >
          {/* A direct header child: the sheet keeps its close's corner clear of Pause and Clear. */}
          <header className="flex items-center gap-[8px] border-b border-border py-[10px] pl-[16px]">
            {/* The sheet is named by this heading, which is always there; the intro stays on the trigger. */}
            <SheetTitle className="text-section">{t("observer.title")}</SheetTitle>
            <div className="ml-auto flex items-center gap-[4px]">
              <RichTooltip avoidCollisions i18nKey="chrome.observerPanel.pause" side="bottom">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={paused ? resume : pause}
                >
                  {paused ? <Play aria-hidden className="size-[14px]" /> : <Pause aria-hidden className="size-[14px]" />}
                  {paused ? t("observer.actions.resume") : t("observer.actions.pause")}
                </Button>
              </RichTooltip>
              <RichTooltip avoidCollisions i18nKey="chrome.observerPanel.clear" side="bottom">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={clear}
                  aria-label={t("observer.actions.clear")}
                >
                  <Trash2 aria-hidden className="size-[14px]" />
                </Button>
              </RichTooltip>
            </div>
          </header>

          <div
            role="group"
            aria-label={t("observer.diagnostics.label")}
            className="flex flex-col gap-[4px] border-b border-border px-[16px] py-[10px] text-fine text-ink-2"
          >
            <p>
              {t("observer.scope.since", {
                time: formatExactDateTime(captureStartedAt),
              })}
            </p>
            <p className="flex flex-wrap items-center gap-x-[8px] gap-y-[2px]">
              <span className="font-medium text-foreground">
                {t(CONNECTION_LABEL_KEYS[status])}
              </span>
              <span>{heartbeatLabel}</span>
            </p>
            {accessRevoked ? (
              <DiagnosticWarning>
                {t("observer.diagnostics.accessRevoked")}
              </DiagnosticWarning>
            ) : null}
            {wildcardDenied ? (
              <DiagnosticWarning>
                {t("observer.diagnostics.wildcardDenied")}
              </DiagnosticWarning>
            ) : null}
            {interrupted ? (
              <DiagnosticWarning>{t("observer.diagnostics.gap")}</DiagnosticWarning>
            ) : null}
            {paused ? (
              <p>{t("observer.diagnostics.paused", { count: pendingCount })}</p>
            ) : null}
            {evictedCount > 0 ? (
              <p>{t("observer.diagnostics.evicted", { count: evictedCount })}</p>
            ) : null}
            {/* This tab's capture is not kept; the workspace's history is. The link lives on the
                panel, not in the intro tip, so the keyboard reaches it. */}
            <Link
              to={`/${slug}/history`}
              onClick={() => setOpen(false)}
              className="self-start rounded-sm text-ink-2 underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 ease-out hover:text-foreground hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:inline-flex pointer-coarse:min-h-[44px] pointer-coarse:items-center"
            >
              {t("observer.storedHistory")}
            </Link>
          </div>

          <div className="flex flex-wrap items-center gap-[4px] border-b border-border px-[16px] py-[10px]">
            <RichTooltip
              avoidCollisions
              i18nKey="chrome.observerPanel.namespaceFilter"
              side="bottom"
            >
              <FilterChip
                active={showAllChip}
                onClick={clearFilters}
                label={t("observer.namespaces.all")}
              />
            </RichTooltip>
            {OBSERVER_NAMESPACES.map((ns) => (
              <FilterChip
                key={ns}
                active={activeFilters.has(ns)}
                onClick={() => toggleFilter(ns)}
                label={t(`observer.namespaces.${ns}`)}
              />
            ))}
            {hasOtherTraffic ? (
              <FilterChip
                active={activeFilters.has(OTHER_FILTER)}
                onClick={() => toggleFilter(OTHER_FILTER)}
                label={t("observer.namespaces.other")}
              />
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-[8px] border-b border-border px-[16px] py-[10px]">
            <Input
              data-testid="observer-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("observer.search.placeholder")}
              aria-label={t("observer.search.label")}
              className="h-[32px] min-w-[160px] flex-1 text-small"
            />
            <span
              data-testid="observer-counts"
              className="shrink-0 text-fine tabular-nums text-ink-2"
            >
              {t("observer.counts", {
                shown: visibleEvents.length,
                total: events.length,
                max: OBSERVER_WIDE_BUFFER_MAX,
              })}
            </span>
          </div>

          <div data-testid="observer-event-list" className="flex-1 overflow-auto">
            {events.length === 0 ? (
              <EmptyState
                headingLevel={3}
                className="px-[16px]"
                title={t("observer.empty.title")}
                description={t("observer.empty.hint")}
              />
            ) : visibleEvents.length === 0 ? (
              <EmptyState
                headingLevel={3}
                className="px-[16px]"
                title={t("observer.empty.filteredTitle")}
                description={t("observer.empty.filteredHint", { count: events.length })}
                action={
                  <Button variant="outline" onClick={clearFiltersAndSearch}>
                    {t("observer.empty.clearFilters")}
                  </Button>
                }
              />
            ) : (
              <ul role="list">
                {visibleEvents.map((evt) => (
                  <ObserverEventRow key={evt.event_id} event={evt} now={now} />
                ))}
              </ul>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

function DiagnosticWarning({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-[6px] font-medium text-foreground">
      <AlertTriangle aria-hidden className="mt-px size-[14px] shrink-0" />
      <span>{children}</span>
    </p>
  );
}

interface FilterChipProps {
  active: boolean;
  onClick: () => void;
  label: string;
}

function FilterChip({ active, onClick, label }: FilterChipProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "inline-flex h-[28px] items-center rounded-[var(--radius-cap)] px-[10px] text-small transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-[44px] pointer-coarse:px-[12px]",
        // Pressed reads by weight and a 3:1 boundary, never by a tint alone.
        active
          ? "bg-surface-1 font-bold text-foreground shadow-[inset_0_0_0_1px_var(--color-control)]"
          : "font-medium text-ink-2 hover:bg-accent hover:text-foreground",
      )}
    >
      {label}
    </button>
  );
}
