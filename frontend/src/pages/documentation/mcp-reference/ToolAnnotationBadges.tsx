// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { StatusLabel } from "@/components/signal";
import { useDocumentationCopy } from "../use-documentation-copy";
import type { ServerSurfaceAnnotations } from "./data";

const HINT_WORD = "font-sans text-small font-semibold text-ink-2";

// Mirrors the MCP tool annotations the model receives on the wire; each hint
// renders only when the server sets it. Only a destructive tool carries a
// state (failure), so only it takes the lamp and the colour.
export function ToolAnnotationBadges({
  annotations,
}: {
  annotations: ServerSurfaceAnnotations;
}) {
  const { copy } = useDocumentationCopy();
  return (
    <>
      {annotations.readOnlyHint ? (
        <span className={HINT_WORD}>{copy.mcpReference.annotationReadOnly}</span>
      ) : null}
      {annotations.destructiveHint ? (
        <StatusLabel kind="failure" className="font-sans text-small">
          {copy.mcpReference.annotationDestructive}
        </StatusLabel>
      ) : null}
      {annotations.idempotentHint ? (
        <span className={HINT_WORD}>{copy.mcpReference.annotationIdempotent}</span>
      ) : null}
    </>
  );
}
