// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Figure, StatusLabel, type LampKind } from "@/components/signal";
import { resolvePipelineValidationMessage } from "@/lib/localized-errors";
import type { PipelineValidationError } from "../../api/pipelineConfig";

// Findings may carry an optional severity; absent severity means "error"
// (the historical default). Warnings are advisory and never block the save.
type Finding = PipelineValidationError & { severity?: string };

interface ValidationSummaryProps {
  errors: Finding[];
}

export function ValidationSummary({ errors }: ValidationSummaryProps) {
  const { t } = useTranslation();
  const blocking = errors.filter((e) => (e.severity ?? "error") === "error");
  const warnings = errors.filter((e) => e.severity === "warning");
  if (blocking.length === 0 && warnings.length === 0) return null;

  return (
    <div className="space-y-[16px]">
      {blocking.length > 0 && (
        <FindingList
          role="alert"
          testId="validation-summary"
          lamp="failure"
          title={t("pipelineBuilder.validationErrors")}
          findings={blocking}
        />
      )}
      {warnings.length > 0 && (
        <FindingList
          role="status"
          testId="validation-warnings"
          lamp="waiting"
          title={t("pipelineBuilder.validationWarnings")}
          findings={warnings}
        />
      )}
    </div>
  );
}

function FindingList({
  role,
  testId,
  lamp,
  title,
  findings,
}: {
  role: "alert" | "status";
  testId: string;
  lamp: LampKind;
  title: string;
  findings: Finding[];
}) {
  const { t, i18n } = useTranslation();
  return (
    <div role={role} data-testid={testId}>
      <p className="flex items-center gap-[8px] border-b border-border pb-[8px] text-body">
        <StatusLabel kind={lamp}>{title}</StatusLabel>
        <Figure className="text-figure text-foreground">{findings.length}</Figure>
      </p>
      <ul role="list">
        {findings.map((err, idx) => (
          <li
            key={`${err.code}-${idx}`}
            className="flex flex-wrap items-baseline gap-x-[10px] gap-y-[2px] border-b border-border py-[8px] text-small text-foreground"
          >
            <code className="font-mono text-fine text-ink-2 [overflow-wrap:anywhere]">
              {err.field || "(root)"}
            </code>
            <span className="min-w-0">{resolvePipelineValidationMessage(err, t, i18n)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
