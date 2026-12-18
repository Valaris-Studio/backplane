// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Figure, Lamp } from "@/components/signal";
import { cn } from "@/lib/utils";
import { useApprovals } from "../hooks/useApprovals";

// The approvals list endpoint returns at most this many rows, so a full page
// means "this many or more", never an exact count.
const APPROVAL_LIST_CAP = 50;

interface ApprovalBadgeProps {
  slug: string;
  // The collapsed rail: the figure alone, on the icon's corner.
  compact?: boolean;
}

export function ApprovalBadge({ slug, compact = false }: ApprovalBadgeProps) {
  const { t } = useTranslation();
  const { data: approvals } = useApprovals(slug, "pending");
  const count = approvals?.length ?? 0;

  if (count === 0) return null;

  const capped = count >= APPROVAL_LIST_CAP;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-[7px] text-figure",
        compact ? "absolute -right-[4px] -top-[4px] rounded-sm bg-sidebar-background px-[2px] leading-[16px]" : "ml-auto",
      )}
    >
      {compact ? null : <Lamp kind="waiting" />}
      <Figure>
        <span aria-hidden="true">{capped ? `${APPROVAL_LIST_CAP}+` : count}</span>
      </Figure>
      <span className="sr-only">
        {capped
          ? t("shell.counters.approvalsCapped", { count: APPROVAL_LIST_CAP })
          : t("shell.counters.approvals", { count })}
      </span>
    </span>
  );
}
