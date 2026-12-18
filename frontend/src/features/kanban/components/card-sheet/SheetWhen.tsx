// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { formatExactDateTime, formatWhen } from "@/lib/format";

// A moment said the product's one way (formatWhen), with the exact moment on hover and
// spoken to screen readers. `relative z-[1]` keeps the hover title above a row's stretched link.
export function SheetWhen({ at, phrase = (when) => when }: { at: string; phrase?: (when: string) => string }) {
  const when = formatWhen(at);
  if (!when) return null;
  const exact = formatExactDateTime(at);
  return (
    <time dateTime={at} title={exact} className="relative z-[1] tabular-nums">
      <span>{phrase(when)}</span>
      <span className="sr-only"> {exact}</span>
    </time>
  );
}
