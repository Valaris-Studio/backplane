// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { StatusLabel } from "@/components/signal";
import { cn } from "@/lib/utils";

// Shown next to a runner's name when the backend reports is_paused=true; reads only server state.
// A paused runner waits on a person to resume it, so it takes the waiting lamp.
export function PausedBadge({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <StatusLabel kind="waiting" className={cn("font-sans text-body", className)}>
      {t("agents.paused")}
    </StatusLabel>
  );
}
