// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Figure, Row, RowList, SectionHeading, StatusLabel } from "@/components/signal";
import { Skeleton } from "@/components/ui/skeleton";
import { extractPlainText } from "@/lib/text-utils";
import { approvalCountFigure } from "@/features/approvals/api/approvals";
import { useApprovals } from "@/features/approvals/hooks/useApprovals";

interface PendingApprovalsPanelProps {
  slug: string;
}

function riskLevel(score: number) {
  if (score < 40) return "low";
  if (score <= 70) return "medium";
  return "high";
}

export function PendingApprovalsPanel({ slug }: PendingApprovalsPanelProps) {
  const { t } = useTranslation();
  const { data: approvals, isLoading } = useApprovals(slug, "pending");
  const pending = approvals ?? [];

  return (
    <section aria-labelledby="runner-pending-approvals" className="space-y-1">
      <SectionHeading
        id="runner-pending-approvals"
        title={t("agents.pendingApprovals")}
        count={isLoading ? undefined : approvalCountFigure(pending.length)}
        actions={
          pending.length > 0 ? (
            <Link
              to={`/${slug}/approvals`}
              className="rounded-sm underline decoration-control decoration-1 underline-offset-4 hover:text-foreground hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {t("agents.viewAllApprovals")}
            </Link>
          ) : null
        }
      />
      {isLoading ? (
        <div aria-busy="true" className="space-y-2 pt-2">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      ) : pending.length === 0 ? (
        <p className="py-3 text-small text-ink-2">{t("agents.noPendingApprovals")}</p>
      ) : (
        <RowList role="list">
          {pending.map((approval) => (
            <Row key={approval.id}>
              <Link
                to={`/${slug}/approvals?approval=${approval.id}`}
                className="grid min-h-[44px] gap-x-6 gap-y-1 py-2.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
              >
                <span className="min-w-0">
                  <span className="block truncate text-row font-semibold text-foreground">
                    {extractPlainText(approval.action_description)}
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-small text-ink-2">
                    <StatusLabel kind="waiting">{t("approvals.status.pending")}</StatusLabel>
                    <span>{approval.agent_name ?? approval.agent_id.slice(0, 8)}</span>
                    <span>{t(`approvals.category.${approval.category}`)}</span>
                  </span>
                </span>
                <span className="text-small text-ink-2 sm:text-right">
                  <span className="text-muted-foreground">{t("approvals.columns.risk")}</span>{" "}
                  <Figure className="text-foreground">{approval.risk_score}</Figure>{" "}
                  <span className="text-muted-foreground">({t(`approvals.risk.${riskLevel(approval.risk_score)}`)})</span>
                </span>
              </Link>
            </Row>
          ))}
        </RowList>
      )}
    </section>
  );
}
