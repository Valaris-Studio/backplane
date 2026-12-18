// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useDomainSync } from "@/hooks/useDomainSync";
import { api } from "@/lib/api";
import { completionKeys } from "@/lib/query-keys";
import { StatusLabel } from "@/components/signal";

interface Props {
  slug: string;
  sourceKind: "note" | "definition" | "prompt" | "configuration";
  sourceId?: string;
  enabled?: boolean;
}
interface Impact {
  attempts: { attempt_id: string; execution_id: string; board_id: string; kind: string; role: string; binding_known: boolean }[];
}

export function CompletionContextWarning({ slug, sourceKind, sourceId, enabled = true }: Props) {
  const { t } = useTranslation();
  const queryKey = completionKeys.contextImpact(slug, sourceKind, sourceId);
  useDomainSync("completion", queryKey);
  useDomainSync("config", queryKey);
  useDomainSync("activity.note", queryKey);
  useDomainSync("activity.definition", queryKey);
  useDomainSync("execution", queryKey);
  const impact = useQuery({
    queryKey,
    queryFn: async ({ signal }) => (await api.get<Impact>(`/workspaces/${slug}/config/completion-context-impact`, {
      signal, params: { source_kind: sourceKind, source_id: sourceId },
    })).data,
    enabled: enabled && !!slug && (sourceKind === "configuration" || !!sourceId),
    retry: false,
  });
  if (!enabled) return null;
  if (impact.isError) return <p role="status" className="text-small text-ink-2">{t("completionContext.impactUnavailable")}</p>;
  if (!impact.data?.attempts.length) return null;
  // Not an <aside>: inside an editor that would add a complementary landmark per warning.
  return <div role="status" className="grid gap-[4px] border-y border-border py-[10px] text-body">
    <p className="font-medium">
      <StatusLabel kind="waiting">
        {t(impact.data.attempts.some((attempt) => !attempt.binding_known) ? "completionContext.legacyWarning" : "completionContext.editWarning")}
      </StatusLabel>
    </p>
    <ul role="list" className="grid gap-[2px] pl-[22px] font-data text-figure text-ink-2">{impact.data.attempts.map((attempt) => <li key={attempt.attempt_id}>
      {attempt.role} · {attempt.attempt_id.slice(0, 8)}
    </li>)}</ul>
    <p className="text-small text-ink-2">{t("completionContext.retryHint")}</p>
  </div>;
}
