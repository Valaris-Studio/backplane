// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Decision } from "./api";

// Null is an explicitly workspace-scoped note. An incomplete old board link
// must never be reinterpreted as a workspace decision.
export function decisionBoard(
  board: string | null | undefined,
  sourceScope: string | null | undefined,
): string | null | undefined {
  if (sourceScope === "workspace" && board == null) return null;
  if ((sourceScope == null || sourceScope === "board") && board) return board;
  return undefined;
}

export function decisionRowBoard(item: Decision) {
  const board = decisionBoard(item.board_id, item.source_scope);
  return board === null && item.source_type !== "note" ? undefined : board;
}

function sourcePath(slug: string, board: string | null) {
  const space = encodeURIComponent(slug);
  return board === null
    ? space
    : `${space}/boards/${encodeURIComponent(board)}`;
}

export function decisionPath(slug: string, board: string | null) {
  return `/workspaces/${sourcePath(slug, board)}/decision-requests`;
}

export function decisionLink(
  slug: string,
  board: string | null,
  id: string,
  context?: URLSearchParams,
) {
  const params = new URLSearchParams({ workspace: slug });
  if (board === null) params.set("source_scope", "workspace");
  else params.set("board", board);
  params.set("question", id);
  for (const key of ["scope", "view"]) {
    const value = context?.get(key);
    if (value) params.set(key, value);
  }
  return "/-/resolution-center?" + params;
}

export function decisionOrigin(item: Decision, board: string | null) {
  const source = item.source_type === "card" ? "/kanban?card=" : "/notes?note=";
  return `/${sourcePath(item.workspace, board)}${source}${encodeURIComponent(item.source_id)}`;
}
