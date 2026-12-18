// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import { Figure, Row, RowList, StatusLabel, type LampKind } from "@/components/signal";
import { formatDuration } from "@/lib/format";
import type { ToolInvocation } from "../api/agents";

interface ToolInvocationListProps {
  invocations: ToolInvocation[];
}

const TOOL_STATUS_LAMP: Record<string, LampKind> = {
  completed: "done",
  failed: "failure",
  started: "live",
};

const DETAIL_CAPTION_CLASSES = "mb-1 text-xs font-semibold text-ink-2";
const DETAIL_BLOCK = "whitespace-pre-wrap rounded-sm bg-surface-1 px-3 py-2 font-mono text-xs leading-relaxed text-foreground";

function formatToolDuration(seconds: number | null): string {
  if (seconds == null) return "-";
  if (seconds < 1) return `${Math.round(seconds * 1000)}ms`;
  return formatDuration(seconds);
}

function InvocationRow({ invocation }: { invocation: ToolInvocation }) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const lamp = TOOL_STATUS_LAMP[invocation.status] ?? "live";

  const expandable = !!(invocation.arguments_summary || invocation.result_summary || invocation.error_message);

  return (
    <Row>
      <button
        type="button"
        className="flex min-h-[44px] w-full items-center gap-3 py-2.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        onClick={() => expandable && setExpanded(!expanded)}
        aria-expanded={expandable ? expanded : undefined}
        aria-controls={expandable ? detailsId : undefined}
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-mono text-body font-semibold text-foreground">{invocation.tool_name}</span>
            <StatusLabel kind={lamp} className="text-small">
              {t(`executions.status.${invocation.status}`)}
            </StatusLabel>
          </span>
          <span className="mt-1 flex items-center gap-3 text-xs text-ink-2">
            {invocation.duration_seconds != null && (
              <Figure>{formatToolDuration(invocation.duration_seconds)}</Figure>
            )}
            <Figure className="text-muted-foreground">#{invocation.position + 1}</Figure>
          </span>
        </span>

        {expandable && (
          <ChevronDown
            aria-hidden
            className={`h-4 w-4 shrink-0 text-ink-2 transition-transform duration-200 ease-out ${expanded ? "" : "-rotate-90"}`}
          />
        )}
      </button>

      {expanded && (
        <div id={detailsId} className="space-y-3 pb-3">
          {invocation.error_message && (
            <div>
              <p className={DETAIL_CAPTION_CLASSES}>
                <StatusLabel kind="failure">{t("agents.errorDetails")}</StatusLabel>
              </p>
              <p className="whitespace-pre-wrap text-small text-foreground">{invocation.error_message}</p>
            </div>
          )}

          {invocation.arguments_summary && (
            <div>
              <p className={DETAIL_CAPTION_CLASSES}>{t("executions.arguments")}</p>
              <pre className={DETAIL_BLOCK}>{invocation.arguments_summary}</pre>
            </div>
          )}

          {invocation.result_summary && (
            <div>
              <p className={DETAIL_CAPTION_CLASSES}>{t("executions.result")}</p>
              <pre className={DETAIL_BLOCK}>{invocation.result_summary}</pre>
            </div>
          )}
        </div>
      )}
    </Row>
  );
}

export function ToolInvocationList({ invocations }: ToolInvocationListProps) {
  const { t } = useTranslation();

  if (!invocations.length) {
    return <p className="py-3 text-small text-ink-2">{t("executions.noInvocations")}</p>;
  }

  const sorted = [...invocations].sort((a, b) => a.position - b.position);

  return (
    <RowList role="list">
      {sorted.map((invocation) => (
        <InvocationRow key={invocation.id} invocation={invocation} />
      ))}
    </RowList>
  );
}
