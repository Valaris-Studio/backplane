// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { AccountMenu } from "@/components/layout/AccountMenu";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import { Button } from "@/components/ui/button";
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
  const identity = useCurrentUser(privateFreshness);
  const owner = accessLost(identity.error) ? undefined : identity.data?.id;
  const active = useSyncExternalStore(
    subscribeToPageAvailability,
    pageAvailable,
  );
  return (
    <div className="relative min-h-screen px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-4xl">
        <header className="mb-8 flex items-center justify-between gap-3">
          <Link to="/" aria-label={t("sessions.discovery.backHome")}>
            <BrandLogo className="h-8 w-auto" />
          </Link>
          <div className="flex items-center gap-2">
            <ThemeSwitcher />
            <LanguageSwitcher />
            <AccountMenu />
          </div>
        </header>
        <main className="space-y-6">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-primary"
          >
            <ArrowLeft className="size-4" />
            {t("sessions.discovery.backHome")}
          </Link>
          <h1 className="text-3xl font-semibold tracking-tight">
            {t("resolution.title")}
          </h1>
          {owner ? (
            <OwnerDraftBoundary
              key={owner}
              owner={owner}
              active={active && identity.isSuccess}
            />
          ) : (
            <PageStatus loading={identity.isPending} error={identity.error} />
          )}
        </main>
      </div>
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
  owner,
  active,
}: {
  owner: string;
  active: boolean;
}) {
  const { t } = useTranslation();
  const [drafts] = useState(() => new ResolutionDrafts());
  return (
    <ResolutionDraftContext.Provider value={drafts}>
      {active ? (
        <AuthorizedCenter owner={owner} />
      ) : (
        <p role="status">{t("resolution.unavailable")}</p>
      )}
    </ResolutionDraftContext.Provider>
  );
}

function AuthorizedCenter({ owner }: { owner: string }) {
  const me = useCurrentUser(privateFreshness);
  if (!me.isSuccess || !me.isFetchedAfterMount || me.data.id !== owner)
    return <PageStatus loading={!me.isError} error={me.error} />;
  return <OwnerCenter key={me.data.id} owner={me.data.id} />;
}

type View = "pending" | "history" | "watches" | "approvals";

function centerSearch(view: View, scope: string) {
  const params = new URLSearchParams();
  if (scope) params.set("scope", scope);
  if (view !== "pending") params.set("view", view);
  return params.toString() ? "?" + params : "";
}

function OwnerCenter({ owner }: { owner: string }) {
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
  const selectedVisible = !workspace || visibleWorkspaces.has(workspace);
  const refresh = useCenterRefresh(owner);
  const base = "/-/resolution-center";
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
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-40 text-sm font-medium">
          {t("resolution.workspace")}
          <select
            className="mt-1 block w-full max-w-full rounded-md border border-border bg-background px-3 py-2"
            value={workspace}
            onChange={(e) => setParams(centerSearch(view, e.target.value))}
          >
            <option value="">{t("resolution.allWorkspaces")}</option>
            {workspace && !selectedVisible && (
              <option value={workspace} disabled>
                {t(inventoryLoading ? "common.loading" : "resolution.workspaceUnavailable")}
              </option>
            )}
            {inventoryReady &&
              inventory.data.map((item) => (
                <option key={item.id} value={item.slug}>
                  {item.name}
                </option>
              ))}
          </select>
        </label>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            void inventory.refetch();
            void refresh();
          }}
        >
          <RefreshCw aria-hidden className="size-4" />
          {t("resolution.refresh")}
        </Button>
      </div>
      <nav
        aria-label={t("resolution.title")}
        className="flex flex-wrap gap-x-5 border-b border-border"
      >
        {topLinks.map((link) => (
          <Link
            key={link.target}
            to={base + centerSearch(link.target, workspace)}
            aria-current={link.active ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex items-center gap-1.5 border-b-2 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring",
              link.active
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {link.label}
            {link.target === "pending" && inventoryReady && selectedVisible && (
              <DecisionBadge
                workspace={workspace}
                membership={[...visibleWorkspaces].sort()}
              />
            )}
          </Link>
        ))}
      </nav>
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
        <section className="space-y-4" aria-label={t("decision.view")}>
          <Link
            to={base + centerSearch(inDecisions ? view : "pending", workspace)}
            className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
          >
            <ArrowLeft aria-hidden className="size-4" />{" "}
            {t("resolution.backToDecisions")}
          </Link>
          {selectedBoard !== undefined &&
          selectedWorkspace &&
          visibleWorkspaces.has(selectedWorkspace) ? (
            <DecisionDetail
              key={JSON.stringify([
                selectedWorkspace,
                selectedBoard,
                selectedQuestion,
              ])}
              owner={owner}
              workspace={selectedWorkspace}
              board={selectedBoard}
              id={selectedQuestion}
            />
          ) : (
            <PageStatus
              loading={inventory.isPending}
              error={inventory.error}
              denied={inventoryReady}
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
              error={inventory.error}
              denied={inventoryReady && !selectedVisible}
              loading={inventoryLoading}
            />
          ) : (
            <div key={workspace} className="space-y-6">
              {inDecisions ? (
                <>
                  <nav
                    className="flex gap-1"
                    aria-label={t("resolution.decisions")}
                  >
                    {(["pending", "history"] as const).map((value) => (
                      <Link
                        key={value}
                        to={base + centerSearch(value, workspace)}
                        aria-current={view === value ? "page" : undefined}
                        className={cn(
                          "rounded-md px-3 py-1.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring",
                          view === value
                            ? "bg-secondary text-secondary-foreground"
                            : "text-muted-foreground hover:bg-accent hover:text-foreground",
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
                        className="sr-only focus:not-sr-only focus:text-primary focus:underline"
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
                <SharedApprovals {...sectionProps} />
              )}
            </div>
          )}
        </>
      )}
    </>
  );
}
