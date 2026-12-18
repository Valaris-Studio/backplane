// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Figure, Lamp } from "@/components/signal";
import { api } from "@/lib/api";
import { resolutionKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import {
  privateFreshness,
  useDecisionRefresh,
  useDecisionRequestOwner,
} from "./api";

const COMPACT_CEILING = 99;

// `lamp={false}` where a bar shows a bare count beside its own label.
export function DecisionBadge({
  workspace,
  membership,
  compact = false,
  lamp = true,
  className,
}: {
  workspace?: string;
  membership?: string[];
  compact?: boolean;
  lamp?: boolean;
  className?: string;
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
        "inline-flex shrink-0 items-center gap-[7px] text-figure",
        compact
          ? "absolute -right-[4px] -top-[4px] rounded-sm bg-sidebar-background px-[2px] leading-[16px]"
          : "ml-auto",
        className,
      )}
    >
      {lamp && !compact ? <Lamp kind="waiting" /> : null}
      <Figure className={lamp ? undefined : "font-bold text-foreground"}>
        <span aria-hidden="true">
          {compact && count.data > COMPACT_CEILING ? `${COMPACT_CEILING}+` : count.data}
        </span>
      </Figure>
      <span className="sr-only">
        {t("resolution.pendingCount", { count: count.data })}
      </span>
    </span>
  );
}
