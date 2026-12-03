// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";

export type LibrarySelectionKind = "skill" | "catalog" | "source";

export interface LibrarySelection {
  kind: LibrarySelectionKind;
  /** Skill slug, catalog id or source id, by kind. */
  id: string;
}

// Also the query parameter names, in the order a link carrying more than one
// is read.
const SELECTION_KINDS: LibrarySelectionKind[] = ["skill", "catalog", "source"];

/** What the detail pane shows, kept in the URL so it can be linked to. */
export function useLibrarySelection() {
  const [searchParams, setSearchParams] = useSearchParams();

  const selection = useMemo<LibrarySelection | null>(() => {
    for (const kind of SELECTION_KINDS) {
      const id = searchParams.get(kind);
      if (id) return { kind, id };
    }
    return null;
  }, [searchParams]);

  const select = useCallback(
    (next: LibrarySelection | null) => {
      // Opening something from the list is a step Back undoes: on a phone the
      // list and the detail replace each other. Browsing skill to skill, or
      // closing one, must not bury the page the person came from under one
      // history entry per row.
      const opensFromList = selection === null && next !== null;
      setSearchParams(
        (current) => {
          const params = new URLSearchParams(current);
          for (const kind of SELECTION_KINDS) params.delete(kind);
          if (next) params.set(next.kind, next.id);
          return params;
        },
        { replace: !opensFromList },
      );
    },
    [selection, setSearchParams],
  );

  return { selection, select };
}
