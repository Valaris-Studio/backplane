// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Fragment, useId, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { ContextLink } from "@/components/shared/ContextLink";
import { SectionHeading, StatusLabel } from "@/components/signal";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { useApprovals } from "@/features/approvals/hooks/useApprovals";
import { useBoards } from "@/features/kanban/api/use-boards";
import { useCurrentUser } from "@/features/notifications/api/use-current-user";
import { useWorkspaces } from "@/features/workspaces/api/use-workspaces";
import { api } from "@/lib/api";
import { WhenTime } from "@/features/dashboard/components/WhenTime";
import { TOUCH_TARGET } from "@/features/dashboard/utils/link-styles";
import { resolutionKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import { extractPlainText } from "@/lib/text-utils";
import {
  agentAttribution,
  privateFreshness,
  useCenter,
  useCenterRefresh,
  useDecisionRefresh,
  useDecisionRequestOwner,
  type Approval,
  type Decision,
} from "../api";
import { decisionLink, decisionRowBoard, resolutionCenterLink } from "../decision-links";
import { accessLost } from "../drafts";

const DEFAULT_LIMIT = 5;
const SKELETON_ROWS = 2;

const SECTION_LINK =
  "rounded-sm underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 ease-out hover:text-foreground hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
// The title's link covers its whole item, so a finger can take the row (F14), not only the
// 21px title line. The item is a positioned grid item: a containing block in every engine.
const ITEM_TITLE_LINK =
  "rounded-sm text-row leading-[21px] font-semibold text-foreground underline-offset-4 outline-none group-hover:underline [overflow-wrap:anywhere] after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring";

// The workspace approvals list stops at 50 rows: a full page means "at least 50".
export const APPROVAL_LIST_LIMIT = 50;

// The Centro's approvals page carries a server-side created_at the shared type omits.
type CenterApproval = Approval & { created_at?: string };

type CenterSection<T> =
  | { status: "complete"; items: T[]; total?: number }
  | { status: "truncated"; items: T[]; next_cursor: string; total?: number }
  | { status: "unavailable" }
  | { status: "unsupported" };

interface PendingApproval {
  id: string;
  workspace: string;
  board: string | null;
  category: string;
  description: string;
  createdAt?: string;
  requester?: string | null;
}

interface AwaitingItem {
  key: string;
  at: string | undefined;
  title: string;
  href: string;
  returnToHome?: boolean;
  excerpt?: string;
  status: string;
  facts: (string | null | undefined)[];
}

type SectionRead<T> =
  | { state: "ready"; items: T[]; truncated: boolean; total?: number }
  | { state: "loading" }
  | { state: "failed" };

interface Scope {
  workspace?: string;
  whereOf: (workspace: string, board: string | null) => string | undefined;
  isVisible: (workspace: string) => boolean;
  approvals: SectionRead<PendingApproval>;
  ready: boolean;
  failed: boolean;
  retry: () => void;
}

// Same key and request as the rail's DecisionBadge, so both read one cached figure.
export function usePendingDecisionCount(workspace?: string) {
  const owner = useDecisionRequestOwner();
  const key = resolutionKeys.count(owner ?? "", workspace, undefined);
  useDecisionRefresh(key);
  return useQuery({
    ...privateFreshness,
    queryKey: key,
    enabled: !!owner,
    queryFn: async ({ signal }) => {
      const { data } = await api.get<{ count: number; workspace?: string }>(
        "/me/resolution-center/question-count",
        { signal, params: { workspace: workspace || undefined } },
      );
      return workspace && data.workspace !== workspace ? 0 : data.count;
    },
  });
}

export function AwaitingMyAnswer({ workspace, limit = DEFAULT_LIMIT }: { workspace?: string; limit?: number }) {
  const profile = useCurrentUser();

  if (!profile.isSuccess) {
    return (
      <AwaitingSection workspace={workspace}>
        {profile.isError ? <LoadFailure onRetry={() => void profile.refetch()} /> : <AwaitingSkeleton />}
      </AwaitingSection>
    );
  }

  const owner = profile.data.id;
  const decisionsAvailable = !!profile.data.decision_requests_available;
  return workspace ? (
    <WorkspaceScope owner={owner} workspace={workspace} decisionsAvailable={decisionsAvailable} limit={limit} />
  ) : (
    <EveryWorkspaceScope owner={owner} decisionsAvailable={decisionsAvailable} limit={limit} />
  );
}

interface ScopeProps {
  owner: string;
  decisionsAvailable: boolean;
  limit: number;
}

// Inside a workspace, approvals come from the list the rail's ApprovalBadge and the status
// sentence count, so the panel shows one figure for them (ENCARGO section 5).
function WorkspaceScope({ workspace, ...props }: ScopeProps & { workspace: string }) {
  const boards = useBoards(workspace);
  const approvals = useApprovals(workspace, "pending");
  const boardNames = new Map((boards.data ?? []).map((board) => [board.id, board.name] as const));
  const scope: Scope = {
    workspace,
    whereOf: (_workspace, board) => (board ? boardNames.get(board) : undefined),
    isVisible: (itemWorkspace) => itemWorkspace === workspace,
    approvals: approvals.isSuccess
      ? {
          state: "ready",
          truncated: approvals.data.length >= APPROVAL_LIST_LIMIT,
          items: approvals.data.map((approval) => ({
            id: approval.id,
            workspace,
            board: approval.board_id,
            category: approval.category,
            description: approval.action_description,
            createdAt: approval.created_at,
            requester: approval.agent_name,
          })),
        }
      : approvals.isError
        ? { state: "failed" }
        : { state: "loading" },
    ready: true,
    failed: false,
    retry: () => void approvals.refetch(),
  };
  return <OwnerFeed {...props} scope={scope} />;
}

// Across workspaces there is no per-workspace badge: approvals come from the Centro.
function EveryWorkspaceScope(props: ScopeProps) {
  const workspaces = useWorkspaces();
  const approvals = useCenter(props.owner, "", "active", "approvals");
  const workspaceNames = new Map((workspaces.data ?? []).map((row) => [row.slug, row.name] as const));
  const page = readSection<CenterApproval>(approvals, "approvals");
  const scope: Scope = {
    whereOf: (itemWorkspace) => workspaceNames.get(itemWorkspace) ?? itemWorkspace,
    isVisible: (itemWorkspace) => workspaceNames.has(itemWorkspace),
    approvals:
      page.state === "ready"
        ? {
            ...page,
            items: page.items.map((approval) => ({
              id: approval.approval_id,
              workspace: approval.workspace,
              board: null,
              category: approval.category,
              description: approval.description,
              createdAt: approval.created_at,
            })),
          }
        : page,
    ready: workspaces.isSuccess,
    failed: !workspaces.data && workspaces.isError,
    retry: () => void workspaces.refetch(),
  };
  return <OwnerFeed {...props} scope={scope} />;
}

function OwnerFeed({ decisionsAvailable, ...props }: ScopeProps & { scope: Scope }) {
  return decisionsAvailable ? <DecisionsAndApprovals {...props} /> : <ApprovalsOnly {...props} />;
}

function DecisionsAndApprovals({ owner, scope, limit }: Omit<ScopeProps, "decisionsAvailable"> & { scope: Scope }) {
  const decisions = useCenter(owner, scope.workspace ?? "", "active", "questions");
  const badgeCount = usePendingDecisionCount(scope.workspace);
  // A failed refresh can retain a count whose authorization was withdrawn.
  // An unavailable first count can still use the authorized page's total.
  const decisionPage: SectionRead<Decision> = accessLost(badgeCount.error) || badgeCount.isRefetchError
    ? { state: "failed" }
    : readSection<Decision>(decisions, "questions");
  const decisionCount =
    badgeCount.data ??
    (badgeCount.isError && decisionPage.state === "ready" ? (decisionPage.total ?? decisionPage.items.length) : undefined);
  return (
    <AwaitingFeed owner={owner} scope={scope} limit={limit} decisionPage={decisionPage} decisionCount={decisionCount} />
  );
}

function ApprovalsOnly({ owner, scope, limit }: Omit<ScopeProps, "decisionsAvailable"> & { scope: Scope }) {
  return <AwaitingFeed owner={owner} scope={scope} limit={limit} decisionPage={NO_DECISIONS} decisionCount={0} />;
}

type CenterQuery = ReturnType<typeof useCenter>;

const NO_DECISIONS: SectionRead<Decision> = { state: "ready", items: [], truncated: false };

// "unsupported" means this caller is never offered the section: nothing to list.
// "unavailable" means the server could not read it this time: a failure to name.
function readSection<T>(query: CenterQuery, section: "questions" | "approvals"): SectionRead<T> {
  if (query.isError) return { state: "failed" };
  const page = query.data?.[section] as CenterSection<T> | undefined;
  if (!page) return { state: "loading" };
  if (page.status === "unsupported") return { state: "ready", items: [], truncated: false };
  if (page.status === "unavailable") return { state: "failed" };
  return { state: "ready", items: page.items, truncated: page.status === "truncated", total: page.total };
}

function AwaitingFeed({
  owner,
  scope,
  limit,
  decisionPage,
  decisionCount,
}: {
  owner: string;
  scope: Scope;
  limit: number;
  decisionPage: SectionRead<Decision>;
  decisionCount: number | undefined;
}) {
  const { t } = useTranslation();
  const refresh = useCenterRefresh(owner);
  const approvalPage = scope.approvals;

  if (decisionPage.state === "failed" || approvalPage.state === "failed" || scope.failed) {
    return (
      <AwaitingSection workspace={scope.workspace}>
        <LoadFailure
          onRetry={() => {
            void refresh();
            scope.retry();
          }}
        />
      </AwaitingSection>
    );
  }
  if (decisionPage.state !== "ready" || approvalPage.state !== "ready" || !scope.ready || decisionCount === undefined) {
    return (
      <AwaitingSection workspace={scope.workspace}>
        <AwaitingSkeleton />
      </AwaitingSection>
    );
  }

  const centerContext = new URLSearchParams(scope.workspace ? { scope: scope.workspace } : {});
  const decisionItems: AwaitingItem[] = decisionPage.items.flatMap((decision) => {
    const board = decisionRowBoard(decision);
    if (board === undefined || !scope.isVisible(decision.workspace)) return [];
    return [
      {
        key: `decision:${decision.id}`,
        at: decision.sent_at,
        title: decision.source_title || t("awaitingMyAnswer.untitledDecision"),
        href: decisionLink(decision.workspace, board, decision.id, centerContext),
        returnToHome: !scope.workspace,
        excerpt: decision.question,
        status: t("awaitingMyAnswer.waitingDecision"),
        facts: [agentAttribution(decision, owner, t) ?? decision.sender_name, scope.whereOf(decision.workspace, board)],
      },
    ];
  });
  const approvalItems: AwaitingItem[] = approvalPage.items.flatMap((approval) => {
    if (!scope.isVisible(approval.workspace)) return [];
    return [
      {
        key: `approval:${approval.id}`,
        at: approval.createdAt,
        title: extractPlainText(approval.description),
        href: `/${encodeURIComponent(approval.workspace)}/approvals?approval=${encodeURIComponent(approval.id)}`,
        status: t("awaitingMyAnswer.approvalPending"),
        facts: [
          t(`approvals.category.${approval.category}`, { defaultValue: approval.category }),
          approval.requester,
          scope.workspace ? scope.whereOf(approval.workspace, approval.board) : scope.whereOf(approval.workspace, null),
        ],
      },
    ];
  });

  const items = [...decisionItems, ...approvalItems]
    .sort((left, right) => Date.parse(right.at ?? "") - Date.parse(left.at ?? "") || 0)
    .slice(0, limit);
  const approvalCount = approvalPage.items.length;
  const total = decisionCount + approvalCount;
  const figure = approvalPage.truncated ? `${total}+` : total;
  // The rail counts decisions and approvals apart; with both kinds here the total says how it splits.
  const breakdown =
    decisionCount > 0 && approvalCount > 0
      ? t("awaitingMyAnswer.breakdown", {
          decisions: t("awaitingMyAnswer.decisions", { count: decisionCount }),
          approvals: t(approvalPage.truncated ? "awaitingMyAnswer.approvalsAtLeast" : "awaitingMyAnswer.approvals", {
            count: approvalCount,
          }),
        })
      : undefined;

  return (
    <AwaitingSection workspace={scope.workspace} count={figure} breakdown={breakdown}>
      {items.length ? (
        <ul role="list">
          {items.map((item) => (
            <AwaitingRow key={item.key} item={item} />
          ))}
        </ul>
      ) : (
        <p className="py-[12px] text-body text-ink-2">{t("awaitingMyAnswer.empty")}</p>
      )}
    </AwaitingSection>
  );
}

function AwaitingSection({
  workspace,
  count,
  breakdown,
  children,
}: {
  workspace?: string;
  count?: number | string;
  breakdown?: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const headingId = useId();
  const CenterLink = workspace ? Link : ContextLink;
  return (
    <section aria-labelledby={headingId} className="min-w-0">
      <SectionHeading
        id={headingId}
        title={t("awaitingMyAnswer.title")}
        count={count}
        countLabel={breakdown}
        actions={
          <CenterLink to={resolutionCenterLink(workspace)} className={cn(SECTION_LINK, TOUCH_TARGET)}>
            {t("awaitingMyAnswer.openCenter")}
          </CenterLink>
        }
      />
      {children}
    </section>
  );
}

function AwaitingRow({ item }: { item: AwaitingItem }) {
  const ItemLink = item.returnToHome ? ContextLink : Link;
  const facts: ReactNode[] = item.facts
    .filter((fact): fact is string => !!fact)
    .map((fact) => <span>{fact}</span>);
  if (item.at) {
    // Above the item's stretched link, so its exact moment still shows on hover.
    facts.push(<WhenTime value={item.at} className="relative z-[1]" />);
  }
  return (
    <li className="group relative grid gap-[4px] border-b border-border py-[12px] transition-colors duration-150 ease-out hover:bg-surface-1 has-[:focus-visible]:bg-surface-1">
      <ItemLink to={item.href} className={ITEM_TITLE_LINK}>
        {item.title}
      </ItemLink>
      {item.excerpt && (
        // Comp 04's side prose: quieter than a reading page, so more items fit the column.
        <p className="line-clamp-3 max-w-[46ch] font-prose text-[15.5px]/[23px] text-ink-2 [overflow-wrap:anywhere]">
          {item.excerpt}
        </p>
      )}
      <div className="mt-[2px] flex flex-wrap items-center gap-x-[14px] gap-y-[4px] text-small">
        <StatusLabel kind="waiting">{item.status}</StatusLabel>
        <span className="text-ink-2">
          {facts.map((fact, index) => (
            <Fragment key={index}>
              {index > 0 && <span aria-hidden="true"> · </span>}
              {fact}
            </Fragment>
          ))}
        </span>
      </div>
    </li>
  );
}

function AwaitingSkeleton() {
  const { t } = useTranslation();
  return (
    <SkeletonRegion label={t("awaitingMyAnswer.loading")}>
      <div data-testid="awaiting-skeleton" className="grid">
        {Array.from({ length: SKELETON_ROWS }, (_, row) => (
          <div key={row} className="grid gap-[8px] border-b border-border py-[12px]">
            <Skeleton className="h-[14px] w-1/2" />
            <Skeleton className="h-[16px] w-11/12" />
            <Skeleton className="h-[12px] w-1/3" />
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}

function LoadFailure({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <div role="alert" className="flex flex-wrap items-center gap-[12px] py-[12px] text-body text-ink-2">
      <p>{t("awaitingMyAnswer.error")}</p>
      <Button variant="outline" onClick={onRetry} className="h-[30px]">
        {t("awaitingMyAnswer.retry")}
      </Button>
    </div>
  );
}
