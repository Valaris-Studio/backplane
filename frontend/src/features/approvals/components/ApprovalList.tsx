// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { AlertTriangle, Search, ShieldCheck, X } from "lucide-react";
import { approvalCountFigure } from "../api/approvals";
import { useApprovals } from "../hooks/useApprovals";
import { ApprovalDecideDialog } from "./ApprovalDecideDialog";
import { useCanWriteSkills } from "@/features/skills/hooks/use-can-write-skills";
import { INLINE_TOUCH_TARGET } from "@/features/dashboard/utils/link-styles";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState } from "@/components/layout/EmptyState";
import { FilterMultiSelect } from "@/components/collection";
import { Figure, Row, RowList, StatusLabel, StatusSentence, type LampKind } from "@/components/signal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { Skeleton } from "@/components/ui/skeleton";
import { formatExactDateTime, formatShortDate } from "@/lib/format";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { extractPlainText } from "@/lib/text-utils";
import type { Approval, ApprovalCategory, ApprovalStatus } from "@/types/approval";

// Only a pending request waits on a person, so only it takes a state color; a rejected or
// expired request never ran (an incomplete ring), an approved one did (a check).
const STATUS_LAMP: Record<ApprovalStatus, LampKind> = {
  pending: "waiting",
  approved: "done",
  auto_approved: "done",
  rejected: "idle",
  expired: "idle",
};


// The full set the UI can filter by, in display order. Mirrors the API enums in
// `types/approval.ts`; keep in sync if the backend grows a new status/category.
const STATUS_OPTIONS: ApprovalStatus[] = [
  "pending",
  "approved",
  "rejected",
  "auto_approved",
  "expired",
];
const CATEGORY_OPTIONS: ApprovalCategory[] = [
  "deletion",
  "bulk_change",
  "permission_change",
  "schema_change",
  "deployment",
  "external_action",
  "skill_publication",
];

// Map category to its tooltip key. Categories the heuristic knows about each
// get a dedicated tooltip explaining what triggers them and how the score
// moves. The `other` fallback (present in i18n but not in the API enum today)
// is intentionally absent — nothing in the table maps to it.
// A fact in the line of facts, holding its help tip's trigger. The outer span is the tip's flex
// item and keeps the line's height; the inline box inside it grows the hit area to 24px under a
// touch pointer without moving the line (ENCARGO 29.5). Clicks on that padding bubble to the trigger.
function TouchFact({ children }: { children: ReactNode }) {
  return (
    <span>
      <span className={INLINE_TOUCH_TARGET}>{children}</span>
    </span>
  );
}

const CATEGORY_TOOLTIP_KEYS: Record<ApprovalCategory, string> = {
  deletion: "approvals.category.deletion",
  bulk_change: "approvals.category.bulk_change",
  deployment: "approvals.category.deployment",
  schema_change: "approvals.category.schema_change",
  permission_change: "approvals.category.permission_change",
  external_action: "approvals.category.external_action",
  skill_publication: "approvals.category.skill_publication",
};

function RiskIndicator({ score }: { score: number }) {
  const { t } = useTranslation();
  const level = score < 40 ? "low" : score <= 70 ? "medium" : "high";

  return (
    <span>
      <span className="text-muted-foreground">{t("approvals.columns.risk")}</span>{" "}
      <Figure className="text-foreground">{score}</Figure>{" "}
      <span className="text-muted-foreground">({t(`approvals.risk.${level}`)})</span>
    </span>
  );
}

// `save_skill` writes the proposed skill's slug into the approval payload.
function proposedSkillSlug(approval: Approval): string | null {
  if (approval.category !== "skill_publication") return null;
  const { slug } = approval.action_payload;
  return typeof slug === "string" && slug ? slug : null;
}

interface ApprovalRowActionsProps {
  slug: string;
  approval: Approval;
  description: string;
  skillRights: ReturnType<typeof useCanWriteSkills>;
  onOpen: (approval: Approval) => void;
}

// Deciding a skill publication publishes the skill, so the backend asks for
// the right to publish skills; every other category stays decidable by any
// member.
function ApprovalRowActions({
  slug,
  approval,
  description,
  skillRights,
  onOpen,
}: ApprovalRowActionsProps) {
  const { t } = useTranslation();
  const skillSlug = proposedSkillSlug(approval);
  const decisionNeedsSkillRights =
    approval.category === "skill_publication" && approval.status === "pending";

  let decisionControl: ReactNode;
  if (decisionNeedsSkillRights && skillRights.isLoading) {
    // Neither control until rights resolve: no Decide that then disappears.
    decisionControl = null;
  } else if (decisionNeedsSkillRights && !skillRights.canWriteSkills) {
    decisionControl = (
      <span className="max-w-[15rem] text-small text-muted-foreground">
        {t("approvals.skillPublication.needsRights")}
      </span>
    );
  } else {
    const isPending = approval.status === "pending";
    decisionControl = (
      <Button
        variant={isPending ? "outline" : "ghost"}
        className="min-h-[44px] sm:min-h-0"
        onClick={() => onOpen(approval)}
        aria-label={t(isPending ? "approvals.actions.decideNamed" : "approvals.actions.viewNamed", {
          name: description,
        })}
      >
        {isPending ? t("approvals.actions.decide") : t("approvals.actions.view")}
      </Button>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 sm:justify-end">
      {skillSlug && (
        <Link
          to={`/${slug}/skills?skill=${encodeURIComponent(skillSlug)}`}
          aria-label={t("approvals.skillPublication.openSkillNamed", { name: skillSlug })}
          className="inline-flex min-h-[44px] items-center whitespace-nowrap rounded-sm text-small font-semibold text-foreground underline decoration-control decoration-1 underline-offset-4 hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {t("approvals.skillPublication.openSkill")}
        </Link>
      )}
      {decisionControl}
    </div>
  );
}

interface ApprovalRowProps {
  slug: string;
  approval: Approval;
  skillRights: ReturnType<typeof useCanWriteSkills>;
  onOpen: (approval: Approval) => void;
}

function ApprovalRow({ slug, approval, skillRights, onOpen }: ApprovalRowProps) {
  const { t } = useTranslation();
  const description = extractPlainText(approval.action_description);

  return (
    <Row>
      <div className="grid gap-x-6 gap-y-2.5 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div className="min-w-0 space-y-1.5">
          <p className="line-clamp-2 text-row font-semibold text-foreground">{description}</p>
          {/* Under touch, wrapped lines sit 8px apart: the facts' 3px touch padding above and below
              leaves 2px clear between lines, so neighbouring touch areas never overlap. */}
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-small text-ink-2 pointer-coarse:gap-y-[8px]">
            <StatusLabel kind={STATUS_LAMP[approval.status]}>
              {t(`approvals.status.${approval.status}`)}
            </StatusLabel>
            <RichTooltip i18nKey={CATEGORY_TOOLTIP_KEYS[approval.category]}>
              <TouchFact>{t(`approvals.category.${approval.category}`)}</TouchFact>
            </RichTooltip>
            <span>
              <span className="text-muted-foreground">{t("approvals.columns.agent")}</span>{" "}
              <span className="font-medium text-foreground">
                {approval.agent_name ?? approval.agent_id.slice(0, 8)}
              </span>
            </span>
            <RichTooltip i18nKey="approvals.riskScore">
              <TouchFact>
                <RiskIndicator score={approval.risk_score} />
              </TouchFact>
            </RichTooltip>
            <RichTooltip i18nKey="approvals.expiry">
              <TouchFact>
                <span className="text-muted-foreground">{t("approvals.columns.created")}</span>{" "}
                <time
                  dateTime={approval.created_at}
                  title={formatExactDateTime(approval.created_at)}
                  className="tabular-nums"
                >
                  <span>{formatShortDate(approval.created_at)}</span>
                  <span className="sr-only">{formatExactDateTime(approval.created_at)}</span>
                </time>
              </TouchFact>
            </RichTooltip>
          </div>
        </div>
        <ApprovalRowActions
          slug={slug}
          approval={approval}
          description={description}
          skillRights={skillRights}
          onOpen={onOpen}
        />
      </div>
    </Row>
  );
}

function ApprovalRowsLoading() {
  return (
    <div aria-busy="true" className="grid">
      {[0, 1, 2].map((index) => (
        <div key={index} className="space-y-2 border-b border-border py-3">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-3 w-1/2" />
        </div>
      ))}
    </div>
  );
}

// Same query, and so the same figure, as the rail's approvals badge.
function usePendingApprovalCount(slug: string) {
  const { data, isError, refetch } = useApprovals(slug, "pending");
  const pendingCount = (data ?? []).filter((approval) => approval.status === "pending").length;
  return {
    pendingCount,
    pendingFigure: approvalCountFigure(pendingCount),
    // A figure the page does not have yet is never shown as zero.
    pendingKnown: data !== undefined,
    pendingUnchecked: isError && data === undefined,
    retryPending: () => void refetch(),
  };
}

// Whatever waits on a person leads; within each group the API's newest-first order holds.
function pendingFirst(approvals: Approval[]) {
  return [
    ...approvals.filter((approval) => approval.status === "pending"),
    ...approvals.filter((approval) => approval.status !== "pending"),
  ];
}

interface ApprovalListProps {
  slug: string;
}

export function ApprovalList({ slug }: ApprovalListProps) {
  const { t } = useTranslation();
  const { data: approvals, isLoading, isError, refetch } = useApprovals(slug);
  const { pendingCount, pendingFigure, pendingKnown, pendingUnchecked, retryPending } = usePendingApprovalCount(slug);
  const skillRights = useCanWriteSkills(slug);
  const [selectedApproval, setSelectedApproval] = useState<Approval | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<string[]>([]);

  const debouncedSearch = useDebouncedValue(search, 300);

  // Keyed on `approvals` alone: `extractPlainText` parses TipTap JSON and walks
  // the doc, so building the haystack inside the filter re-parsed every row on
  // every keystroke.
  const searchIndex = useMemo(() => {
    const index = new Map<string, string>();
    for (const a of approvals ?? []) {
      index.set(
        a.id,
        `${extractPlainText(a.action_description)} ${
          a.agent_name ?? a.agent_id
        } ${a.decided_by_name ?? ""}`.toLowerCase(),
      );
    }
    return index;
  }, [approvals]);

  const filtered = useMemo(() => {
    const list = approvals ?? [];
    const q = debouncedSearch.trim().toLowerCase();
    return pendingFirst(
      list.filter((a) => {
        if (statusFilter.length && !statusFilter.includes(a.status)) return false;
        if (categoryFilter.length && !categoryFilter.includes(a.category)) return false;
        if (q && !searchIndex.get(a.id)?.includes(q)) return false;
        return true;
      }),
    );
  }, [approvals, debouncedSearch, statusFilter, categoryFilter, searchIndex]);

  const hasApprovals = (approvals?.length ?? 0) > 0;

  function openApproval(approval: Approval) {
    setSelectedApproval(approval);
    setDialogOpen(true);
  }

  function clearFilters() {
    setSearch("");
    setStatusFilter([]);
    setCategoryFilter([]);
  }

  function showPendingOnly() {
    clearFilters();
    setStatusFilter(["pending"]);
  }

  let body: ReactNode;
  if (isLoading) {
    body = <ApprovalRowsLoading />;
  } else if (isError) {
    body = (
      <EmptyState
        icon={AlertTriangle}
        title={t("approvals.loadError")}
        description={t("approvals.loadErrorHint")}
        action={
          <Button variant="outline" onClick={() => void refetch()}>
            {t("approvals.retry")}
          </Button>
        }
      />
    );
  } else if (!hasApprovals) {
    body = (
      <EmptyState
        icon={ShieldCheck}
        title={t("approvals.empty")}
        description={t("approvals.emptyHint")}
      />
    );
  } else {
    body = (
      <>
        <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
          {/* Same layout as CollectionToolbar's search: its own full-width row below sm. */}
          <div className="relative min-w-0 basis-full sm:max-w-md sm:flex-1 sm:basis-auto">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("approvals.filter.searchPlaceholder")}
              aria-label={t("approvals.filter.searchPlaceholder")}
              className="h-9 pl-9 pr-9"
            />
            {search ? (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label={t("approvals.filter.clearSearch")}
                className="absolute right-1 top-1/2 inline-grid size-[30px] -translate-y-1/2 place-items-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          <FilterMultiSelect
            label={t("approvals.filter.status")}
            options={STATUS_OPTIONS.map((v) => ({
              value: v,
              label: t(`approvals.status.${v}`),
            }))}
            value={statusFilter}
            onChange={setStatusFilter}
          />
          <FilterMultiSelect
            label={t("approvals.filter.category")}
            options={CATEGORY_OPTIONS.map((v) => ({
              value: v,
              label: t(`approvals.category.${v}`),
            }))}
            value={categoryFilter}
            onChange={setCategoryFilter}
          />

          <span className="ml-auto text-small text-muted-foreground tabular-nums">
            {t("approvals.filter.resultCount", {
              count: filtered.length,
              total: approvals?.length ?? 0,
            })}
          </span>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={Search}
            title={t("approvals.noMatch")}
            description={t("approvals.noMatchHint")}
            action={
              <Button variant="outline" onClick={clearFilters}>
                {t("approvals.clearFilters")}
              </Button>
            }
          />
        ) : (
          <RowList role="list" aria-label={t("approvals.listLabel")}>
            {filtered.map((approval) => (
              <ApprovalRow
                key={approval.id}
                slug={slug}
                approval={approval}
                skillRights={skillRights}
                onOpen={openApproval}
              />
            ))}
          </RowList>
        )}
      </>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <PageHeader title={t("approvals.title")} />
        {hasApprovals && pendingUnchecked && (
          <p role="status" className="flex flex-wrap items-baseline gap-x-[10px] text-lead text-ink-2">
            <span>{t("approvals.statusUnchecked")}</span>
            <button
              type="button"
              onClick={retryPending}
              className="rounded-sm font-semibold text-foreground underline decoration-control decoration-1 underline-offset-4 hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {t("approvals.retry")}
            </button>
          </p>
        )}
        {hasApprovals && !pendingUnchecked && !pendingKnown && <div aria-hidden="true" className="h-6" />}
        {hasApprovals && pendingKnown && (
          <StatusSentence
            label={t("approvals.statusLabel")}
            quiet={t("approvals.statusQuiet")}
            clauses={[
              {
                key: "pending",
                count: pendingFigure,
                kind: "waiting",
                label: t("approvals.pendingClause", { count: pendingCount }),
                onClick: showPendingOnly,
              },
            ]}
          />
        )}
      </div>

      <div className="space-y-3">{body}</div>

      <ApprovalDecideDialog
        slug={slug}
        approval={selectedApproval}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
      />
    </div>
  );
}
