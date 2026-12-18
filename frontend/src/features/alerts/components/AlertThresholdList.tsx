// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/layout/EmptyState";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  Figure,
  Row,
  RowList,
  SectionHeading,
  StatusLabel,
} from "@/components/signal";
import {
  useAlertThresholds,
  useDeleteAlert,
  useUpdateAlert,
} from "../hooks/useAlerts";
import { CreateAlertDialog } from "./CreateAlertDialog";
import type { AlertThreshold } from "../api/alerts";

const OPERATOR_LABELS: Record<string, string> = {
  gt: ">",
  gte: ">=",
  lt: "<",
  lte: "<=",
  eq: "=",
};

const THRESHOLDS_HEADING_ID = "alert-thresholds-heading";

interface AlertThresholdListProps {
  slug: string;
  boardId?: string;
  // True when the caller is board-scoped by design (e.g. BoardAlertsPage)
  // but the board hasn't resolved to its canonical id yet: holds the fetch
  // instead of falling through to `useAlertThresholds`'s no-boardId branch,
  // which means "workspace-wide" and would flash the wrong list.
  boardPending?: boolean;
}

function AlertRow({
  threshold,
  slug,
  boardId,
}: {
  threshold: AlertThreshold;
  slug: string;
  boardId?: string;
}) {
  const { t } = useTranslation();
  const updateAlert = useUpdateAlert(slug, boardId);
  const deleteAlert = useDeleteAlert(slug, boardId);

  return (
    <Row className="grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[18px] py-[8px]">
      <div className="grid min-w-0 gap-y-[2px] sm:grid-cols-[minmax(0,1fr)_minmax(0,16rem)_8rem] sm:items-center sm:gap-x-[18px]">
        <span className="text-row font-semibold text-foreground">{threshold.name}</span>
        <span className="text-small text-ink-2">
          {t(`alerts.metrics.${threshold.metric}`)}{" "}
          <span className="font-data text-figure text-foreground">
            {OPERATOR_LABELS[threshold.operator] ?? threshold.operator}
          </span>{" "}
          <Figure className="text-figure text-foreground">{threshold.value}</Figure>
        </span>
        <span className="text-small">
          {threshold.is_active ? (
            <StatusLabel kind="live">{t("alerts.active")}</StatusLabel>
          ) : (
            <StatusLabel kind="idle">{t("alerts.inactive")}</StatusLabel>
          )}
        </span>
      </div>

      <div className="flex items-center gap-[4px]">
        <Button
          variant="ghost"
          size="sm"
          aria-label={t(threshold.is_active ? "alerts.disableNamed" : "alerts.enableNamed", {
            name: threshold.name,
          })}
          onClick={() =>
            updateAlert.mutate({
              thresholdId: threshold.id,
              data: { is_active: !threshold.is_active },
            })
          }
        >
          {threshold.is_active ? t("alerts.disable") : t("alerts.enable")}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="size-[30px] text-failure hover:text-failure"
          onClick={() => deleteAlert.mutate(threshold.id)}
          aria-label={t("a11y.alerts.deleteThresholdNamed", { name: threshold.name })}
        >
          <Trash2 aria-hidden="true" />
        </Button>
      </div>
    </Row>
  );
}

export function AlertThresholdList({
  slug,
  boardId,
  boardPending,
}: AlertThresholdListProps) {
  const { t } = useTranslation();
  const [createOpen, setCreateOpen] = useState(false);
  const { data: thresholds, isLoading, isError, isFetching, refetch } = useAlertThresholds(slug, boardId, {
    enabled: !boardPending,
  });

  function renderThresholds() {
    if (isLoading) {
      return (
        <SkeletonRegion>
          {[0, 1, 2].map((index) => (
            <div key={index} className="flex min-h-[44px] items-center gap-[18px] border-b border-border">
              <Skeleton className="h-[16px] w-[30%]" />
              <Skeleton className="h-[14px] w-[20%]" />
            </div>
          ))}
        </SkeletonRegion>
      );
    }
    if (isError) {
      return (
        <div role="alert">
          <EmptyState
            className="py-[16px]"
            title={t("alerts.loadErrorTitle")}
            description={t("alerts.loadErrorHint")}
            action={
              <Button variant="outline" disabled={isFetching} onClick={() => void refetch()}>
                {t("alerts.retry")}
              </Button>
            }
          />
        </div>
      );
    }
    if (!thresholds?.length) {
      // The header's Create alert is the screen's primary; the empty state offers the same action quietly.
      return (
        <EmptyState
          className="py-[16px]"
          title={t("alerts.noThresholds")}
          description={t("alerts.emptyHint")}
          action={
            <Button variant="outline" onClick={() => setCreateOpen(true)}>
              <Plus aria-hidden="true" />
              {t("alerts.create")}
            </Button>
          }
        />
      );
    }
    return (
      <RowList aria-labelledby={THRESHOLDS_HEADING_ID}>
        {thresholds.map((threshold) => (
          <AlertRow
            key={threshold.id}
            threshold={threshold}
            slug={slug}
            boardId={boardId}
          />
        ))}
      </RowList>
    );
  }

  return (
    <div className="grid gap-[var(--page-section-gap)]">
      <PageHeader
        slim
        title={t("alerts.title")}
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus aria-hidden="true" />
            {t("alerts.create")}
          </Button>
        }
      />

      <section aria-labelledby={THRESHOLDS_HEADING_ID} className="grid">
        <SectionHeading
          id={THRESHOLDS_HEADING_ID}
          title={
            <RichTooltip i18nKey="budget.alerts" side="bottom">
              <span>{t("alerts.thresholds")}</span>
            </RichTooltip>
          }
          count={thresholds?.length}
        />
        {renderThresholds()}
      </section>

      <CreateAlertDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        slug={slug}
        boardId={boardId}
      />
    </div>
  );
}
