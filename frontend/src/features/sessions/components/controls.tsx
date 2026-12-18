// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

// An inline error: the failure lamp and its words in failure ink.
export const FAILURE_LINE = "flex items-start gap-[8px] text-body text-failure [&>svg]:mt-[5px]";

interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  // Warning-tinted when selected: a choice that sends more than usual.
  tone?: "warning";
  disabled?: boolean;
}

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: SegmentedOption<T>[];
  onChange: (value: T) => void;
  className?: string;
}

export function Segmented<T extends string>({ label, value, options, onChange, className }: SegmentedProps<T>) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "inline-flex shrink-0 gap-0.5",
        className,
      )}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              "h-[28px] whitespace-nowrap rounded-[var(--radius-cap)] px-[10px] text-small pointer-coarse:min-h-[44px] transition-[background-color,color,box-shadow] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
              // Selection reads by weight and a 3:1 boundary, never by a tint alone.
              selected
                ? "bg-surface-1 font-bold text-foreground shadow-[inset_0_0_0_1px_var(--color-control)]"
                : "font-medium text-ink-2 hover:bg-accent hover:text-foreground",
              selected && option.tone === "warning" && "text-waiting",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

interface SwitchProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  // In a table cell the column header carries the visible label.
  hideLabel?: boolean;
}

export function Switch({ label, checked, onChange, hideLabel = false }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="group relative inline-flex min-h-[36px] items-center gap-2 rounded-[var(--radius-cap)] px-1 text-body font-medium pointer-coarse:min-h-[44px] text-ink-2 transition-colors duration-150 ease-out hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span
        aria-hidden
        className={cn(
          "relative h-[1.1rem] w-[1.9rem] shrink-0 rounded-full border transition-colors duration-150",
          checked ? "border-transparent bg-foreground" : "border-control bg-background",
        )}
      >
        <span
          className={cn(
            "absolute top-[0.1rem] size-[0.8rem] rounded-full transition-[left] duration-150 ease-out",
            checked ? "left-[calc(100%-0.9rem)] bg-background" : "left-[0.1rem] bg-control",
          )}
        />
      </span>
      {hideLabel ? <span className="sr-only">{label}</span> : label}
    </button>
  );
}
