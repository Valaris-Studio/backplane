// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { isApiError } from "@/lib/api-error";
import type {
  McpConnectionWorkspaceAccess,
  McpGrantableWorkspace,
  McpWorkspaceChoice,
} from "@/types/mcp-connection";
import { CARDS_WRITE, NOTES_WRITE, type WriteScope } from "./scopes";

export interface AccessibleWorkspace {
  id: string;
  name: string;
  // The person's current role there allows writing notes and cards.
  canWrite: boolean;
  boards: ReadonlyArray<{ id: string; name: string }>;
}

export interface WorkspaceAccess {
  allBoards: boolean;
  boardIds: ReadonlySet<string>;
}

// Holds only ticked workspaces: a workspace missing from it is not granted.
export type WorkspaceAccessSelection = ReadonlyMap<string, WorkspaceAccess>;

export type SelectionGap = { kind: "noWorkspace" } | { kind: "noBoards"; workspace: AccessibleWorkspace };

export function accessibleWorkspace(workspace: McpGrantableWorkspace): AccessibleWorkspace {
  return {
    id: workspace.id,
    name: workspace.name,
    canWrite: workspace.can_write ?? workspace.can_write_notes,
    boards: workspace.boards,
  };
}

export function chosenWorkspaces(
  workspaces: readonly AccessibleWorkspace[],
  selection: WorkspaceAccessSelection,
): AccessibleWorkspace[] {
  return workspaces.filter(({ id }) => selection.has(id));
}

function existingBoardIds(workspace: AccessibleWorkspace, access: WorkspaceAccess): string[] {
  return workspace.boards.filter(({ id }) => access.boardIds.has(id)).map(({ id }) => id);
}

// What still keeps the selection from being granted, or null when nothing does.
export function selectionGap(
  workspaces: readonly AccessibleWorkspace[],
  selection: WorkspaceAccessSelection,
): SelectionGap | null {
  const chosen = chosenWorkspaces(workspaces, selection);
  if (chosen.length === 0) return { kind: "noWorkspace" };
  const incomplete = chosen.find((workspace) => {
    const access = selection.get(workspace.id)!;
    return !access.allBoards && existingBoardIds(workspace, access).length === 0;
  });
  return incomplete ? { kind: "noBoards", workspace: incomplete } : null;
}

// The server keeps the first workspace as the connection's main one, so the
// editor sends the current main workspace first when it is still ticked.
export function workspaceChoices(
  workspaces: readonly AccessibleWorkspace[],
  selection: WorkspaceAccessSelection,
  firstWorkspaceId?: string,
): McpWorkspaceChoice[] {
  const chosen = chosenWorkspaces(workspaces, selection);
  const first = chosen.filter(({ id }) => id === firstWorkspaceId);
  return [...first, ...chosen.filter(({ id }) => id !== firstWorkspaceId)].map((workspace) => {
    const access = selection.get(workspace.id)!;
    return {
      workspace_id: workspace.id,
      all_boards: access.allBoards,
      board_ids: access.allBoards ? [] : existingBoardIds(workspace, access),
    };
  });
}

export function selectionFromConnection(
  workspaces: readonly McpConnectionWorkspaceAccess[],
): WorkspaceAccessSelection {
  return new Map(
    workspaces.map((workspace) => [
      workspace.id,
      { allBoards: workspace.all_boards, boardIds: new Set(workspace.boards.map(({ id }) => id)) },
    ]),
  );
}

export function joinNames(
  names: readonly string[],
  language: string | undefined,
  type: "conjunction" | "disjunction" = "conjunction",
): string {
  return new Intl.ListFormat(language ?? "en", { type }).format(names);
}

// The server may name the refused scope; when it does not, card changes are
// blamed if they were sent. Either message tells the person what to clear.
export function refusedWriteScope(error: unknown, sentScopes: readonly string[]): WriteScope {
  const named = isApiError(error) ? error.errorParams.scope : undefined;
  if (named === NOTES_WRITE || named === CARDS_WRITE) return named;
  return sentScopes.includes(CARDS_WRITE) ? CARDS_WRITE : NOTES_WRITE;
}
