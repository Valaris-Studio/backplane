// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { SectionHeading, StatusLabel } from "@/components/signal";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { formatNumber, formatUsd } from "@/lib/format";
import { Skeleton } from "@/components/ui/skeleton";
import { useBudgetStatus, useUpdateAgent } from "../hooks/useAgentMetrics";

// The share of the budget past which the old panel turned amber.
const BUDGET_NEAR_LIMIT_PERCENT = 80;

interface BudgetPanelProps {
  agentId: string;
  slug: string;
}

export function BudgetPanel({ agentId, slug }: BudgetPanelProps) {
  const { t } = useTranslation();
  const { data: status, isLoading } = useBudgetStatus(agentId);
  const updateAgent = useUpdateAgent(slug);
  const [budgetInput, setBudgetInput] = useState("");
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (status && !editing) {
      setBudgetInput(status.budget_usd?.toString() ?? "");
    }
  }, [status, editing]);

  function handleSave() {
    const value = budgetInput.trim() === "" ? null : parseFloat(budgetInput);
    updateAgent.mutate(
      { agentId, data: { budget_usd: value } },
      { onSuccess: () => setEditing(false) },
    );
  }

  if (isLoading) {
    return <Skeleton aria-busy="true" className="h-40 w-full" />;
  }

  const progressValue =
    status?.percentage_used != null
      ? Math.min(status.percentage_used, 100)
      : 0;

  // The figure stays ink; crossing a threshold is said by the lamp and word in the heading.
  const progressVariant = status?.is_exceeded ? "font-semibold text-failure" : "text-foreground";

  return (
    <section aria-labelledby={`runner-budget-${agentId}`} className="space-y-4">
      <SectionHeading
        as="h3"
        id={`runner-budget-${agentId}`}
        title={
          <RichTooltip i18nKey="budget.usage">
            <span>{t("agents.budgetStatus")}</span>
          </RichTooltip>
        }
        actions={
          <>
            {status?.is_exceeded && (
              <RichTooltip i18nKey="budget.exceeded" side="bottom">
                <StatusLabel kind="failure">{t("agents.budgetExceeded")}</StatusLabel>
              </RichTooltip>
            )}
            {!status?.is_exceeded && (status?.percentage_used ?? 0) > BUDGET_NEAR_LIMIT_PERCENT && (
              <StatusLabel kind="waiting">{t("agents.budgetNearLimit")}</StatusLabel>
            )}
            {status?.budget_usd == null && !status?.is_exceeded && (
              <StatusLabel kind="idle">{t("agents.noBudget")}</StatusLabel>
            )}
          </>
        }
      />
      <div className="space-y-4">
        {status?.budget_usd != null && (
          <div className="space-y-2">
            <div className="flex justify-between text-small">
              <span className={progressVariant}>
                {t("agents.budgetUsed", {
                  percentage:
                    status.percentage_used != null
                      ? formatNumber(status.percentage_used, {
                          minimumFractionDigits: 1,
                          maximumFractionDigits: 1,
                        })
                      : formatNumber(0),
                })}
              </span>
              <span className="text-muted-foreground">
                {formatUsd(status.spent_usd)} / {formatUsd(status.budget_usd)}
              </span>
            </div>
            <Progress value={progressValue} className="h-2" />
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <p className="text-xs text-muted-foreground">
              {t("agents.budgetUsd")}
            </p>
            <p className="font-data text-figure text-foreground">
              {status?.budget_usd != null
                ? formatUsd(status.budget_usd)
                : "\u2014"}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">
              {t("agents.spent")}
            </p>
            <p className="font-data text-figure text-foreground">
              {formatUsd(status?.spent_usd ?? 0)}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">
              <RichTooltip i18nKey="budget.periodReset" side="top">
                <span>{t("agents.remaining")}</span>
              </RichTooltip>
            </p>
            <p className="font-data text-figure text-foreground">
              {status?.remaining_usd != null
                ? formatUsd(status.remaining_usd)
                : "\u2014"}
            </p>
          </div>
        </div>

        <div className="flex items-end gap-2 pt-2">
          <div className="flex-1">
            <label htmlFor="budget-input" className="text-fine font-semibold text-ink-2">
              {t("agents.budgetUsd")}
            </label>
            <Input
              id="budget-input"
              type="number"
              min="0"
              step="0.01"
              placeholder={t("agents.noBudget")}
              value={budgetInput}
              onChange={(e) => {
                setEditing(true);
                setBudgetInput(e.target.value);
              }}
            />
          </div>
          {editing && (
            <Button
              size="sm"
              onClick={handleSave}
              disabled={updateAgent.isPending}
            >
              {t("agents.saveBudget")}
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
