// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { formatNumber } from "@/lib/format";

export interface CountUpProps {
  value: number;
  /** Formats the displayed number; defaults to plain digits. Suffixes like "%" belong outside. */
  format?: (value: number) => string;
  className?: string;
  /** Accepted for existing callers; the figure no longer counts, so it has no effect. */
  duration?: number;
  /** Fractional digits to display (e.g. 1 for "75.0"). */
  decimals?: number;
}

// Nothing moves on its own: the figure shows its final value at once.
export function CountUp({ value, format, className, decimals = 0 }: CountUpProps) {
  const text = format
    ? format(value)
    : formatNumber(value, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });

  return (
    <span data-slot="count-up" className={className}>
      {text}
    </span>
  );
}
