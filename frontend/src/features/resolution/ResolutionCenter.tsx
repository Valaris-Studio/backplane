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
import { extractPlainText } from "@/lib/text-utils";
import {
  useCenter,
  useCenterRefresh,
  privateFreshness,
  type WatchStatus,
} from "./api";
import {
  accessLost,
  ResolutionDraftContext,
  ResolutionDrafts,
  useResolutionDrafts,
} from "./drafts";
import { DecisionRow, DecisionDetail } from "./DecisionRow";
import { TrackMention } from "./TrackMention";
import { WatchRow } from "./WatchRow";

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
            <p role="status">
              {t(
                identity.isPending
                  ? "common.loading"
                  : "resolution.unavailable",
              )}
            </p>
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
  const { t } = useTranslation();
  const me = useCurrentUser(privateFreshness);
  if (!me.isSuccess || !me.isFetchedAfterMount || me.data.id !== owner)
    return (
      <p role="status">
        {t(me.isError ? "resolution.unavailable" : "common.loading")}
      </p>
    );
  return <OwnerCenter key={me.data.id} owner={me.data.id} />;
}

function OwnerCenter({ owner }: { owner: string }) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const delivery = params.get("mention");
  const selectedQuestion = params.get("question");
  const selectedBoard = params.get("board");
  const selectedWorkspace = params.get("workspace");
  const drafts = useResolutionDrafts();
  const [workspace, setWorkspace] = useState(drafts.workspace);
  const [status, setStatus] = useState<WatchStatus>(drafts.status);
  const inventory = useWorkspaces(privateFreshness);
  useEffect(() => {
    if (inventory.isSuccess)
      drafts.revokeMissingWorkspaces(
        new Set(inventory.data.map((row) => row.slug)),
      );
    else if (accessLost(inventory.error))
      drafts.revokeMissingWorkspaces(new Set());
  }, [drafts, inventory.data, inventory.error, inventory.isSuccess]);
  const visibleWorkspaces = new Set(
    inventory.isSuccess ? inventory.data.map((row) => row.slug) : [],
  );
  const selectedVisible =
    !workspace || inventory.data?.some((row) => row.slug === workspace);
  const refresh = useCenterRefresh(owner);

  return (
    <>
      {selectedQuestion &&
        (selectedBoard &&
        selectedWorkspace &&
        visibleWorkspaces.has(selectedWorkspace) ? (
          <DecisionDetail
            key={selectedQuestion}
            owner={owner}
            workspace={selectedWorkspace}
            board={selectedBoard}
            id={selectedQuestion}
          />
        ) : (
          <p role="status">
            {t(
              inventory.isPending ? "common.loading" : "resolution.unavailable",
            )}
          </p>
        ))}
      {delivery && (
        <TrackMention
          key={delivery}
          owner={owner}
          delivery={delivery}
          visibleWorkspaces={visibleWorkspaces}
          finish={() => setParams({}, { replace: true })}
        />
      )}
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-40 text-sm font-medium">
          {t("resolution.workspace")}
          <select
            className="mt-1 block w-full rounded-md border border-border bg-background px-3 py-2"
            value={workspace}
            onChange={(e) => {
              drafts.workspace = e.target.value;
              setWorkspace(e.target.value);
            }}
          >
            <option value="">{t("resolution.allWorkspaces")}</option>
            {inventory.isSuccess &&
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
          <RefreshCw className="size-4" />
          {t("resolution.refresh")}
        </Button>
      </div>
      {inventory.isSuccess && selectedVisible ? (
        <CenterSections
          key={JSON.stringify([workspace, status])}
          owner={owner}
          workspace={workspace}
          visibleWorkspaces={visibleWorkspaces}
          selectedQuestion={selectedQuestion}
          status={status}
          setStatus={(value) => {
            drafts.status = value;
            setStatus(value);
          }}
        />
      ) : (
        <p role="status">
          {t(inventory.isPending ? "common.loading" : "resolution.unavailable")}
        </p>
      )}
    </>
  );
}

function CenterSections({
  owner,
  workspace,
  status,
  setStatus,
  visibleWorkspaces,
  selectedQuestion,
}: {
  owner: string;
  workspace: string;
  status: WatchStatus;
  setStatus: (status: WatchStatus) => void;
  visibleWorkspaces: Set<string>;
  selectedQuestion: string | null;
}) {
  const { t } = useTranslation();
  const [watchCursor, setWatchCursor] = useState<string>();
  const [approvalCursor, setApprovalCursor] = useState<string>();
  const initial = useCenter(owner, workspace, status);
  const nextWatches = useCenter(
    owner,
    workspace,
    status,
    "watches",
    watchCursor,
  );
  const nextApprovals = useCenter(
    owner,
    workspace,
    status,
    "approvals",
    approvalCursor,
  );
  const [questionCursor, setQuestionCursor] = useState<string>();
  const more = useCenter(owner, workspace, status, "questions", questionCursor);
  const questionQuery = questionCursor ? more : initial;
  const questions =
    initial.isSuccess &&
    initial.isFetchedAfterMount &&
    questionQuery.isSuccess &&
    questionQuery.isFetchedAfterMount
      ? questionQuery.data.questions
      : undefined;
  const watchQuery = watchCursor ? nextWatches : initial;
  const approvalQuery = approvalCursor ? nextApprovals : initial;
  const watches =
    watchQuery.isSuccess && initial.isSuccess
      ? watchQuery.data.watches
      : undefined;
  const approvals =
    approvalQuery.isSuccess && initial.isSuccess
      ? approvalQuery.data.approvals
      : undefined;

  const drafts = useResolutionDrafts();
  useEffect(() => {
    // An absent row can be on another page. Only a complete first page or
    // an explicit access denial revokes reply drafts in this workspace scope.
    // Requester notes belong to the source detail, outside the responder inbox.
    const denied = accessLost(initial.error) || accessLost(questionQuery.error);
    if (!denied && (questionCursor || questions?.status !== "complete")) return;
    const pending = new Set(
      questions?.status === "complete" ? questions.items.map((q) => q.id) : [],
    );
    for (const [id, answer] of drafts.answers) {
      if (
        (!workspace || answer.workspace === workspace) &&
        (denied || (!answer.requesterNote && !pending.has(id)))
      )
        drafts.answers.delete(id);
    }
  }, [
    drafts,
    initial.error,
    questionQuery.error,
    questions,
    questionCursor,
    workspace,
  ]);
  useEffect(() => {
    if (!watches || watches.status !== "complete" || watchCursor) return;
    const present = new Set(watches.items.map((row) => row.id));
    for (const [id, edit] of drafts.edits) {
      if (
        edit.status === status &&
        (!workspace || edit.workspace === workspace) &&
        !present.has(id)
      )
        drafts.edits.delete(id);
    }
  }, [drafts, watches, workspace, status, watchCursor]);

  const watchRows =
    watches && watches.status !== "unavailable"
      ? watches.items.filter((row) => visibleWorkspaces.has(row.workspace))
      : [];
  const approvalRows =
    approvals && approvals.status !== "unavailable"
      ? approvals.items.filter((row) => visibleWorkspaces.has(row.workspace))
      : [];
  return (
    <div className="divide-y divide-border border-y border-border">
      <section className="space-y-3 py-5" aria-labelledby="private-watches">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="private-watches" className="text-xl font-semibold">
            {t("resolution.privateWatches")}
          </h2>
          <div className="flex gap-1">
            {(["active", "closed"] as const).map((value) => (
              <Button
                key={value}
                size="sm"
                variant={status === value ? "secondary" : "ghost"}
                aria-pressed={status === value}
                onClick={() => setStatus(value)}
              >
                {t(`resolution.${value}`)}
              </Button>
            ))}
          </div>
        </div>
        {watches && watches.status !== "unavailable" ? (
          <>
            {watchRows.length ? (
              <ul className="divide-y divide-border">
                {watchRows.map((watch) => (
                  <WatchRow key={watch.id} watch={watch} owner={owner} />
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t(
                  status === "active"
                    ? "resolution.emptyActive"
                    : "resolution.emptyClosed",
                )}
              </p>
            )}
            <PageControls
              cursor={watchCursor}
              next={
                watches.status === "truncated" ? watches.next_cursor : undefined
              }
              navigate={setWatchCursor}
            />
          </>
        ) : (
          <>
            <p role="status">
              {t(
                watchQuery.isPending
                  ? "common.loading"
                  : "resolution.unavailable",
              )}
            </p>
            <PageControls cursor={watchCursor} navigate={setWatchCursor} />
          </>
        )}
      </section>
      <section className="space-y-3 py-5" aria-labelledby="shared-approvals">
        <h2 id="shared-approvals" className="text-xl font-semibold">
          {t("resolution.sharedApprovals")}
        </h2>
        {approvals && approvals.status !== "unavailable" ? (
          <>
            {approvalRows.length ? (
              <ul className="divide-y divide-border">
                {approvalRows.map((approval) => (
                  <li key={approval.approval_id} className="space-y-1 py-3">
                    <p className="text-xs text-muted-foreground">
                      {approval.workspace} ·{" "}
                      {t(`approvals.category.${approval.category}`, {
                        defaultValue: approval.category,
                      })}
                    </p>
                    <Link
                      className="break-words text-sm font-medium text-primary hover:underline"
                      to={`/${encodeURIComponent(approval.workspace)}/approvals?approval=${encodeURIComponent(approval.approval_id)}`}
                    >
                      {extractPlainText(approval.description)}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t("resolution.emptyApprovals")}
              </p>
            )}
            <PageControls
              cursor={approvalCursor}
              next={
                approvals.status === "truncated"
                  ? approvals.next_cursor
                  : undefined
              }
              navigate={setApprovalCursor}
            />
          </>
        ) : (
          <>
            <p role="status">
              {t(
                approvalQuery.isPending
                  ? "common.loading"
                  : "resolution.unavailable",
              )}
            </p>
            <PageControls
              cursor={approvalCursor}
              navigate={setApprovalCursor}
            />
          </>
        )}
      </section>
      <section className="space-y-2 py-5">
        <h2 className="text-xl font-semibold">{t("resolution.questions")}</h2>
        {questions && "items" in questions ? (
          <>
            {questions.items
              .filter(
                (q) =>
                  q.id !== selectedQuestion &&
                  visibleWorkspaces.has(q.workspace),
              )
              .map((q) => (
                <DecisionRow key={q.id} owner={owner} item={q} />
              ))}
            {!questions.items.length && <p>{t("decision.empty")}</p>}
            <PageControls
              cursor={questionCursor}
              next={
                questions.status === "truncated"
                  ? questions.next_cursor
                  : undefined
              }
              navigate={setQuestionCursor}
            />
          </>
        ) : (
          <p>
            {t(
              questionQuery.isPending
                ? "common.loading"
                : questions?.status === "unsupported"
                  ? "resolution.unsupported"
                  : "resolution.unavailable",
            )}
          </p>
        )}
      </section>
    </div>
  );
}

function PageControls({
  cursor,
  next,
  navigate,
}: {
  cursor?: string;
  next?: string;
  navigate: (cursor?: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex gap-2">
      {cursor && (
        <Button size="sm" variant="outline" onClick={() => navigate()}>
          {t("resolution.first")}
        </Button>
      )}
      {next && (
        <Button size="sm" variant="outline" onClick={() => navigate(next)}>
          {t("resolution.next")}
        </Button>
      )}
    </div>
  );
}
