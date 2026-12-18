// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { formatExactDateTime, formatWhen } from "@/lib/format";

// A moment said the product's one way (formatWhen), with the exact moment on
// hover and spoken to screen readers. `relative z-[1]` lifts it above a row's
// stretched link so the hover title still shows.
export function TemplateWhen({
  at,
  phrase,
}: {
  at: string;
  phrase: (when: string) => string;
}) {
  const exact = formatExactDateTime(at);
  return (
    <time dateTime={at} title={exact} className="relative z-[1]">
      <span>{phrase(formatWhen(at))}</span>{" "}
      <span className="sr-only">{exact}</span>
    </time>
  );
}
