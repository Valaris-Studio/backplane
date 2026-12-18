// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createContext, useContext, useSyncExternalStore } from "react";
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

interface AnswerDraft {
  workspace: string;
  board: string | null;
  text: string;
  requesterNote: boolean;
}

export class ResolutionDrafts {
  selection?: SelectionDraft;
  readonly cursors = new Map<string, string>();
  readonly edits = new Map<string, EditDraft>();
  private readonly answerMap = new Map<string, AnswerDraft>();
  readonly answers: ReadonlyMap<string, AnswerDraft> = this.answerMap;
  private readonly listeners = new Set<() => void>();
  status: WatchStatus = "active";

  subscribeAnswers = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  setAnswer(id: string, draft: AnswerDraft | undefined) {
    if (draft) this.answerMap.set(id, draft);
    else if (!this.answerMap.delete(id)) return;
    for (const listener of this.listeners) listener();
  }

  revokeMissingWorkspaces(visible: Set<string>) {
    if (this.selection && !visible.has(this.selection.workspace))
      this.selection = undefined;
    for (const [id, answer] of this.answers) {
      if (!visible.has(answer.workspace)) this.setAnswer(id, undefined);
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

// The queue and the editor share the same in-memory, owner-scoped answers.
// A row subscribes only to its own marker, so typing does not redraw the queue.
export function useAnswerSnapshot<T>(read: (answers: ReadonlyMap<string, AnswerDraft>) => T) {
  const drafts = useResolutionDrafts();
  return useSyncExternalStore(drafts.subscribeAnswers, () => read(drafts.answers));
}

export function accessLost(error: unknown) {
  return isApiError(error) && [401, 403, 404].includes(error.status);
}
