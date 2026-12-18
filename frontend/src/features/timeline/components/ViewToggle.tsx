// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Grid3X3, LayoutGrid, Rows3 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ViewMode } from "../hooks/use-view-mode";

interface Props {
  viewMode: ViewMode;
  onChange: (mode: ViewMode) => void;
}

const OPTIONS: { mode: ViewMode; icon: typeof Rows3; labelKey: string }[] = [
  { mode: "rich", icon: Rows3, labelKey: "timeline.view.rich" },
  { mode: "compact", icon: LayoutGrid, labelKey: "timeline.view.compact" },
  { mode: "dense", icon: Grid3X3, labelKey: "timeline.view.dense" },
];

export function ViewToggle({ viewMode, onChange }: Props) {
  const { t } = useTranslation();

  return (
    <div
      role="group"
      aria-label={t("timeline.view.toggleLabel")}
      className="inline-flex items-center gap-0.5"
    >
      {OPTIONS.map(({ mode, icon: Icon, labelKey }) => {
        const pressed = viewMode === mode;
        const label = t(labelKey);
        return (
          <button
            key={mode}
            type="button"
            aria-pressed={pressed}
            aria-label={label}
            title={label}
            onClick={() => onChange(mode)}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-cap)] px-2.5 text-[13px] transition-[background-color,color] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              // Pressed reads by weight and a 3:1 boundary, never by a tint alone.
              pressed
                ? "bg-surface-1 font-bold text-foreground shadow-[inset_0_0_0_1px_var(--color-control)]"
                : "font-medium text-ink-2 hover:bg-accent hover:text-foreground",
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        );
      })}
    </div>
  );
}
