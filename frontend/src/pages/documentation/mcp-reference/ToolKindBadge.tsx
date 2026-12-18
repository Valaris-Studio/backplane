// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ToolKind } from "./data";

// A kind is a category, not a state, so it is a word in ink: colour stays
// reserved for live, waiting and failure.
export function ToolKindBadge({ kind }: { kind: ToolKind }) {
  return (
    <span data-doc-technical className="font-sans text-small font-semibold text-ink-2">
      {kind}
    </span>
  );
}
