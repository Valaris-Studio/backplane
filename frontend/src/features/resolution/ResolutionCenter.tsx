// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Link, parsePath, useSearchParams } from "react-router-dom";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { useReturnToOrigin } from "@/components/shared/ContextLink";
import { EmptyState } from "@/components/layout/EmptyState";
import { usePanels, type Panels } from "@/components/layout/PanelLayout";
import { GlobalBar } from "@/components/layout/GlobalBar";
import { MAIN_CONTENT_ID } from "@/components/layout/main-content-id";
import { PageHeader } from "@/components/layout/PageHeader";
import { TabNav } from "@/components/layout/TabNav";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCurrentUser } from "@/features/notifications/api/use-current-user";
import { useWorkspaces } from "@/features/workspaces/api/use-workspaces";
import { cn } from "@/lib/utils";
import { useCenterRefresh, privateFreshness } from "./api";
import {
  accessLost,
  ResolutionDraftContext,
  ResolutionDrafts,
  useResolutionDrafts,
} from "./drafts";
import {
  DecisionDetail,
  DecisionDraftAccess,
} from "./DecisionRow";
import { DecisionBadge } from "./DecisionBadge";
import { decisionBoard } from "./decision-links";
import { DecisionQueue } from "./DecisionQueue";
import { PrivateWatches, SharedApprovals } from "./PersonalSections";
import { PageStatus } from "./CenterPage";
import { TrackMention } from "./TrackMention";

export function ResolutionCenter() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const selected = params.get("question");
  const panels = usePanels("decision");
  const { reveal } = panels;
  useLayoutEffect(() => {
    if (selected) reveal(1);
  }, [selected, reveal]);
  const identity = useCurrentUser(privateFreshness);
  const owner = accessLost(identity.error) ? undefined : identity.data?.id;
  const active = useSyncExternalStore(
    subscribeToPageAvailability,
    pageAvailable,
  );
  return (
    <div className={cn("bg-background", selected && panels.isDesktop ? "flex h-dvh flex-col" : "min-h-screen")}>
      <GlobalBar panelControls={selected && owner && active ? panels.controls : null} />
      <main
        id={MAIN_CONTENT_ID}
        ref={panels.containerRef}
        tabIndex={-1}
        className={cn("min-w-0 focus:outline-none", selected
          ? "flex min-h-0 flex-1 flex-col"
          : "mx-auto grid w-full max-w-[1200px] grid-cols-1 content-start gap-[24px] px-[16px] pt-[30px] pb-[64px] sm:px-[40px]")}
      >
        <PageHeader title={t("resolution.title")} className={selected ? "sr-only" : undefined} />
        {owner ? (
          <OwnerDraftBoundary
            key={owner}
            panels={panels}
            owner={owner}
            active={active && identity.isSuccess}
          />
        ) : (
          <PageStatus headingLevel={2} loading={identity.isPending} error={identity.error} onRetry={() => void identity.refetch()} retrying={identity.isFetching} />
        )}
      </main>
    </div>
  );
}

function subscribeToPageAvailability(changed: () => void) {
  document.addEventListener("visibilitychange", changed);
  window.addEventListener("online", changed);
  window.addEventListener("offline", changed);
  return () => {
    document.removeEventListener("visibilitychange", changed);
    window.removeEventListener("online", changed);
    window.removeEventListener("offline", changed);
  };
}

function pageAvailable() {
  return navigator.onLine && !document.hidden;
}

function OwnerDraftBoundary({
  panels,
  owner,
  active,
}: {
  owner: string;
  active: boolean;
  panels: Panels;
}) {
  const { t } = useTranslation();
  const [drafts] = useState(() => new ResolutionDrafts());
  return (
    <ResolutionDraftContext.Provider value={drafts}>
      {active ? (
        <AuthorizedCenter panels={panels} owner={owner} />
      ) : (
        <EmptyState title={t("resolution.unavailableTitle")} description={t("resolution.unavailable")} />
      )}
    </ResolutionDraftContext.Provider>
  );
}

function AuthorizedCenter({ owner, panels }: { owner: string; panels: Panels }) {
  const me = useCurrentUser(privateFreshness);
  if (!me.isSuccess || !me.isFetchedAfterMount || me.data.id !== owner)
    return <PageStatus headingLevel={2} loading={!me.isError} error={me.error} onRetry={() => void me.refetch()} retrying={me.isFetching} />;
  return <OwnerCenter panels={panels} key={me.data.id} owner={me.data.id} />;
}

type View = "pending" | "history" | "watches" | "approvals";

function centerSearch(view: View, scope: string) {
  const params = new URLSearchParams();
  if (scope) params.set("scope", scope);
  if (view !== "pending") params.set("view", view);
  return params.toString() ? "?" + params : "";
}

function OwnerCenter({ owner, panels }: { owner: string; panels: Panels }) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const delivery = params.get("mention");
  const selectedQuestion = params.get("question");
  const selectedBoard = decisionBoard(
    params.get("board"),
    params.get("source_scope"),
  );
  const selectedWorkspace = params.get("workspace");
  const workspace = params.get("scope") ?? "";
  const destination = params.get("view");
  const view: View = delivery
    ? "watches"
    : destination === "history" ||
        destination === "watches" ||
        destination === "approvals"
      ? destination
      : "pending";
  const drafts = useResolutionDrafts();
  const inventory = useWorkspaces(privateFreshness);
  const inventoryReady = inventory.isSuccess && inventory.isFetchedAfterMount;
  const inventoryLoading = inventory.isPending || (!inventoryReady && inventory.isFetching);
  useEffect(() => {
    if (inventoryReady)
      drafts.revokeMissingWorkspaces(
        new Set(inventory.data.map((row) => row.slug)),
      );
    else if (accessLost(inventory.error))
      drafts.revokeMissingWorkspaces(new Set());
  }, [drafts, inventory.data, inventory.error, inventoryReady]);
  const workspaceNames = new Map(
    inventoryReady
      ? inventory.data.map((row) => [row.slug, row.name] as const)
      : [],
  );
  const visibleWorkspaces = new Set(workspaceNames.keys());
  const sourceWorkspace = inventoryReady ? inventory.data.find(row => row.slug === selectedWorkspace) : undefined;
  const selectedVisible = !workspace || visibleWorkspaces.has(workspace);
  const unavailableScope = t(inventoryLoading ? "common.loading" : "resolution.workspaceUnavailable");
  const refresh = useCenterRefresh(owner);
  const base = "/-/resolution-center";
  const returnToList = useReturnToOrigin(href => {
    const origin = parsePath(href);
    const list = new URLSearchParams(origin.search);
    return inventoryReady && selectedVisible && !!sourceWorkspace &&
      origin.pathname === base && !list.has("question") && !list.has("mention") &&
      (list.get("scope") ?? "") === workspace && (list.get("view") ?? "pending") === view;
  });
  const sectionProps = { owner, workspace, visibleWorkspaces };
  const decisionProps = { owner, workspace, workspaceNames };
  const inDecisions = view === "pending" || view === "history";
  const topLinks = [
    {
      label: t("resolution.decisions"),
      target: "pending",
      active: inDecisions,
    },
    {
      label: t("resolution.tracking"),
      target: "watches",
      active: view === "watches",
    },
    {
      label: t("resolution.approvals"),
      target: "approvals",
      active: view === "approvals",
    },
  ] as const;

  return (
    <>
      <div className={selectedQuestion ? "flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-border px-[16px] py-[6px]" : "contents"}>
        {selectedQuestion && (
          <Link
            to={base + centerSearch(inDecisions ? view : "pending", workspace)}
            onClick={returnToList}
            className="inline-flex min-h-[44px] items-center gap-2 justify-self-start rounded-sm text-body font-semibold text-ink-2 underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 ease-out hover:text-foreground hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <ArrowLeft aria-hidden className="size-4" />{" "}
            {t("resolution.backToDecisions")}
          </Link>
        )}
        <div className={cn("flex flex-wrap items-end gap-x-3 gap-y-2", selectedQuestion && "min-w-0 grow")}>
          <div className="grid min-w-0 flex-1 gap-[6px] sm:max-w-xs">
            <label htmlFor="resolution-scope" className={selectedQuestion ? "sr-only" : "text-small font-semibold text-ink-2"}>
              {t("resolution.workspace")}
            </label>
            <Select
              value={workspace}
              onValueChange={(value) => setParams(centerSearch(view, value))}
            >
              <SelectTrigger id="resolution-scope" className="h-[36px]">
                <SelectValue placeholder={t("resolution.allWorkspaces")}>
                  {workspace ? (workspaceNames.get(workspace) ?? unavailableScope) : undefined}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">{t("resolution.allWorkspaces")}</SelectItem>
                {workspace && !selectedVisible && (
                  <SelectItem value={workspace} disabled>
                    {unavailableScope}
                  </SelectItem>
                )}
                {inventoryReady &&
                  inventory.data.map((item) => (
                    <SelectItem key={item.id} value={item.slug}>
                      {item.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            variant="outline"
            onClick={() => {
              void inventory.refetch();
              void refresh();
            }}
          >
            <RefreshCw aria-hidden className="size-4" />
            {t("resolution.refresh")}
          </Button>
        </div>
        {/* One row that scrolls with a fade at 390px instead of wrapping under its rule. */}
        <div className={selectedQuestion ? "min-w-0 max-w-full" : "contents"}>
          <TabNav
            label={t("resolution.title")}
            basePath={base}
            tabs={topLinks.map((link) => ({
              key: link.target,
              label: link.label,
              to: base + centerSearch(link.target, workspace),
              active: link.active,
              badge:
                link.target === "pending" && inventoryReady && selectedVisible ? (
                  <DecisionBadge workspace={workspace} membership={[...visibleWorkspaces].sort()} />
                ) : undefined,
            }))}
          />
        </div>
      </div>
      {Array.from(drafts.answers, ([id, draft]) =>
        (id !== selectedQuestion ||
          draft.workspace !== selectedWorkspace ||
          draft.board !== selectedBoard) &&
        visibleWorkspaces.has(draft.workspace) ? (
          <DecisionDraftAccess
            key={id}
            owner={owner}
            workspace={draft.workspace}
            board={draft.board}
            id={id}
          />
        ) : null,
      )}
      {selectedQuestion ? (
        <section className="min-h-0 flex-1" aria-label={t("decision.view")}>
          {selectedBoard !== undefined &&
          sourceWorkspace ? (
            <DecisionDetail
              panels={panels}
              scope={workspace}
              workspaceNames={workspaceNames}
              history={view === "history"}
              fromSent={params.get("queue") === "sent_questions"}
              owner={owner}
              workspace={sourceWorkspace.slug}
              workspaceId={sourceWorkspace.id}
              board={selectedBoard}
              id={selectedQuestion}
            />
          ) : (
            <PageStatus
              headingLevel={2}
              loading={inventory.isPending}
              error={inventory.error}
              denied={inventoryReady}
              onRetry={() => void inventory.refetch()}
              retrying={inventory.isFetching}
            />
          )}
        </section>
      ) : (
        <>
          {delivery && (
            <TrackMention
              key={delivery}
              owner={owner}
              delivery={delivery}
              visibleWorkspaces={visibleWorkspaces}
              finish={() =>
                setParams(centerSearch("watches", workspace), { replace: true })
              }
            />
          )}
          {!inventoryReady || !selectedVisible ? (
            <PageStatus
              headingLevel={2}
              error={inventory.error}
              denied={inventoryReady && !selectedVisible}
              loading={inventoryLoading}
              onRetry={() => void inventory.refetch()}
              retrying={inventory.isFetching}
            />
          ) : (
            <div key={workspace} className="grid min-w-0 gap-[32px]">
              {inDecisions ? (
                <>
                  <nav
                    className="-mb-4 flex gap-0.5"
                    aria-label={t("resolution.decisions")}
                  >
                    {(["pending", "history"] as const).map((value) => (
                      <Link
                        key={value}
                        to={base + centerSearch(value, workspace)}
                        aria-current={view === value ? "page" : undefined}
                        className={cn(
                          "inline-flex h-[28px] items-center rounded-[var(--radius-cap)] px-[10px] text-small pointer-coarse:min-h-[44px] transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                          view === value
                            ? "bg-surface-1 font-bold text-foreground shadow-[inset_0_0_0_1px_var(--color-control)]"
                            : "font-medium text-ink-2 hover:bg-accent hover:text-foreground",
                        )}
                      >
                        {t(
                          value === "pending"
                            ? "resolution.pending"
                            : "resolution.decisionHistory",
                        )}
                      </Link>
                    ))}
                  </nav>
                  {view === "history" ? (
                    <DecisionQueue
                      key="history"
                      {...decisionProps}
                      section="question_history"
                    />
                  ) : (
                    <>
                      <a
                        href="#sent_questions-title"
                        className="sr-only rounded-sm text-body font-semibold underline decoration-control underline-offset-4 focus:not-sr-only focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        {t("resolution.skipToSent")}
                      </a>
                      <DecisionQueue {...decisionProps} section="questions" />
                      <DecisionQueue
                        {...decisionProps}
                        section="sent_questions"
                      />
                      <DecisionQueue
                        {...decisionProps}
                        section="paused_questions"
                      />
                    </>
                  )}
                </>
              ) : view === "watches" ? (
                <PrivateWatches {...sectionProps} />
              ) : (
                <SharedApprovals {...sectionProps} workspaceNames={workspaceNames} />
              )}
            </div>
          )}
        </>
      )}
    </>
  );
}
