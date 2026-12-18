// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { formatPercentage } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { BoardCardDistribution } from "@/types/dashboard";
import { distributionSegments } from "../utils/board-buckets";

// 2dp is finer than a pixel at any width the bar renders.
function widthOf(share: number) {
  return `${Number((share * 100).toFixed(2))}%`;
}

export function BoardDistributionBar({
  distribution,
  total,
  className,
}: {
  distribution: BoardCardDistribution;
  total: number;
  className?: string;
}) {
  const { t } = useTranslation();
  const segments = distributionSegments(distribution, total);
  const description = segments.length
    ? segments
        .map((segment) =>
          t("workspacePanel.boards.segment", {
            label: t(segment.label),
            count: segment.count,
            percent: formatPercentage(segment.share, { maximumFractionDigits: 0 }),
          }),
        )
        .join(", ")
    : t("workspacePanel.boards.noCards");

  return (
    <span
      role="img"
      aria-label={description}
      className={cn("flex h-[8px] gap-px bg-surface-3", className)}
    >
      {segments.map((segment) => (
        <span
          key={segment.key}
          data-bucket={segment.key}
          className={cn("block h-full", segment.swatchClassName)}
          style={{ width: widthOf(segment.share) }}
        />
      ))}
    </span>
  );
}
