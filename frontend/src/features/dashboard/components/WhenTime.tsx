// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { formatExactDateTime, formatWhen } from "@/lib/format";

// When something happened, said the one shared way ("hace 12 min", "ayer", "16 oct"),
// with the exact moment kept for screen readers and on hover (ENCARGO section 27).
export function WhenTime({ value, className }: { value: string; className?: string }) {
  const exactMoment = formatExactDateTime(value);
  return (
    <time dateTime={value} title={exactMoment} className={className}>
      <span aria-hidden="true">{formatWhen(value)}</span>
      <span className="sr-only">{exactMoment}</span>
    </time>
  );
}
