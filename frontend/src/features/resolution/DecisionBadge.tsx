// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import { resolutionKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import {
  privateFreshness,
  useDecisionRefresh,
  useDecisionRequestOwner,
} from "./api";

export function DecisionBadge({
  workspace,
  membership,
  compact = false,
}: {
  workspace?: string;
  membership?: string[];
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const owner = useDecisionRequestOwner();
  const key = resolutionKeys.count(owner ?? "", workspace, membership);
  useDecisionRefresh(key);
  const count = useQuery({
    ...privateFreshness,
    queryKey: key,
    enabled: !!owner,
    queryFn: async ({ signal }) => {
      const { data } = await api.get<{ count: number; workspace?: string }>(
        "/me/resolution-center/question-count",
        { signal, params: { workspace: workspace || undefined } },
      );
      // A reader predating the workspace filter can return a global count.
      return workspace && data.workspace !== workspace ? 0 : data.count;
    },
  });
  if (
    !owner ||
    !count.isSuccess ||
    !count.isFetchedAfterMount ||
    count.data <= 0
  ) {
    return null;
  }

  return (
    <span
      className={cn(
        "inline-flex min-w-4 shrink-0 items-center justify-center rounded-full bg-secondary px-1.5 text-xs font-medium leading-4 text-secondary-foreground tabular-nums",
        compact && "absolute right-0 top-0 px-1",
      )}
    >
      <span aria-hidden="true">
        {compact && count.data > 99 ? "99+" : count.data}
      </span>
      <span className="sr-only">
        {t("resolution.pendingCount", { count: count.data })}
      </span>
    </span>
  );
}
