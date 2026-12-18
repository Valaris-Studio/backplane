// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { cn } from "@/lib/utils";

interface FilterToggleProps {
  label: string;
  active: boolean;
  onChange: (next: boolean) => void;
  icon?: React.ReactNode;
}

export function FilterToggle({ label, active, onChange, icon }: FilterToggleProps) {
  return (
    <button
      type="button"
      onClick={() => onChange(!active)}
      aria-pressed={active}
      className={cn(
        "inline-flex h-[28px] items-center gap-1.5 rounded-[var(--radius-cap)] border px-2.5 text-[12.5px] pointer-coarse:h-[44px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "border-control bg-surface-1 font-bold text-foreground"
          : "border-transparent font-medium text-ink-2 hover:bg-accent hover:text-accent-foreground",
      )}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
