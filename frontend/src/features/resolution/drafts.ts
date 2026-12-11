// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createContext, useContext } from "react";
import { isApiError } from "@/lib/api-error";
import type { WatchStatus } from "./api";

export interface SelectionDraft {
  delivery: string;
  revision: string;
  workspace: string;
  ask: string;
  label: string;
  annotation: string;
  occurrence: string;
  receipt?: { payload: string; id: string };
}

export interface EditDraft {
  workspace: string;
  status: WatchStatus;
  initialLabel: string;
  initialAnnotation: string | null;
  label: string;
  annotation: string;
}

export class ResolutionDrafts {
  selection?: SelectionDraft;
  readonly edits = new Map<string, EditDraft>();
  readonly answers = new Map<
    string,
    {
      workspace: string;
      board: string | null;
      text: string;
      requesterNote: boolean;
    }
  >();
  status: WatchStatus = "active";

  revokeMissingWorkspaces(visible: Set<string>) {
    if (this.selection && !visible.has(this.selection.workspace))
      this.selection = undefined;
    for (const [id, answer] of this.answers) {
      if (!visible.has(answer.workspace)) this.answers.delete(id);
    }
    for (const [id, edit] of this.edits) {
      if (!visible.has(edit.workspace)) this.edits.delete(id);
    }
  }
}

export const ResolutionDraftContext = createContext<ResolutionDrafts | null>(
  null,
);

export function useResolutionDrafts() {
  const drafts = useContext(ResolutionDraftContext);
  if (!drafts)
    throw new Error("Expected the personal resolution draft boundary");
  return drafts;
}

export function accessLost(error: unknown) {
  return isApiError(error) && [401, 403, 404].includes(error.status);
}
