// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCollectionTimestamp, type CollectionTimestampKind } from "@/components/collection";
import { formatExactDateTime } from "@/lib/format";

/** "Updated 3 min ago", with the exact moment on hover and for screen readers (section 27). */
export function NoteStamp({ kind, at, className }: { kind: CollectionTimestampKind; at: string; className?: string }) {
  const stamp = useCollectionTimestamp();
  const exact = formatExactDateTime(at);
  return (
    <time dateTime={at} title={exact} className={className}>
      <span>{stamp(kind, at)}</span>
      <span className="sr-only">{exact}</span>
    </time>
  );
}
