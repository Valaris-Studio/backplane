// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useCreateAlert } from "../hooks/useAlerts";

const METRICS = [
  "health_score",
  "stale_card_count",
  "overdue_card_count",
  "agent_efficiency",
  "reversion_rate",
  "handoff_friction",
  "cost_usd_7d",
  "cost_usd_30d",
] as const;

const OPERATORS = [
  { value: "gt", label: ">" },
  { value: "gte", label: ">=" },
  { value: "lt", label: "<" },
  { value: "lte", label: "<=" },
  { value: "eq", label: "=" },
] as const;

const FIELD_LABEL_STYLE = "text-small font-semibold text-foreground";

interface CreateAlertDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slug: string;
  boardId?: string;
}

export function CreateAlertDialog({
  open,
  onOpenChange,
  slug,
  boardId,
}: CreateAlertDialogProps) {
  const { t } = useTranslation();
  const fieldId = useId();
  const createAlert = useCreateAlert(slug, boardId);
  const [name, setName] = useState("");
  const [metric, setMetric] = useState("");
  const [operator, setOperator] = useState("");
  const [value, setValue] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    createAlert.mutate(
      {
        name,
        metric,
        operator,
        value: parseFloat(value),
        board_id: boardId,
      },
      {
        onSuccess: () => {
          onOpenChange(false);
          setName("");
          setMetric("");
          setOperator("");
          setValue("");
        },
      },
    );
  };

  const isValid = name && metric && operator && value && !isNaN(parseFloat(value));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("alerts.createTitle")}</DialogTitle>
          <DialogDescription>{t("alerts.createDescription")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="grid gap-[14px]">
          <div className="grid gap-[6px]">
            <label htmlFor={`${fieldId}-name`} className={FIELD_LABEL_STYLE}>
              {t("alerts.name")}
            </label>
            <Input
              id={`${fieldId}-name`}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("alerts.namePlaceholder")}
            />
          </div>

          <div className="grid gap-[12px] sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <div className="grid gap-[6px]">
              <span id={`${fieldId}-metric`} className={FIELD_LABEL_STYLE}>
                {t("alerts.metric")}
              </span>
              <Select value={metric} onValueChange={setMetric}>
                {/* Named by its label; the Select primitive adds the value it shows after it. */}
                <SelectTrigger aria-labelledby={`${fieldId}-metric`}>
                  <SelectValue placeholder={t("alerts.selectMetric")} />
                </SelectTrigger>
                <SelectContent>
                  {METRICS.map((m) => (
                    <SelectItem key={m} value={m}>
                      {t(`alerts.metrics.${m}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-[6px]">
              <span id={`${fieldId}-operator`} className={FIELD_LABEL_STYLE}>
                {t("alerts.operator")}
              </span>
              <Select value={operator} onValueChange={setOperator}>
                <SelectTrigger aria-labelledby={`${fieldId}-operator`} className="font-data">
                  <SelectValue placeholder={t("alerts.selectOperator")} />
                </SelectTrigger>
                <SelectContent>
                  {OPERATORS.map((op) => (
                    <SelectItem key={op.value} value={op.value}>
                      {op.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-[6px]">
              <label htmlFor={`${fieldId}-value`} className={FIELD_LABEL_STYLE}>
                {t("alerts.value")}
              </label>
              <Input
                id={`${fieldId}-value`}
                className="font-data"
                type="number"
                step="any"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="0"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={!isValid || createAlert.isPending}
            >
              {createAlert.isPending
                ? t("common.saving")
                : t("alerts.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
