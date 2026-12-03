// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Note deep-link grammar, mirroring card-link.ts: a notes page carrying the
 * note id in the `note` search param — board-scoped notes tab when a board is
 * known, else the workspace notes page.
 */
export interface NoteLinkReference {
  slug: string;
  boardId?: string;
  noteId: string;
  revision?: number;
}

export const NOTE_SEARCH_PARAM = "note";
export const REVISION_SEARCH_PARAM = "revision";

// Note history stores sequence numbers in PostgreSQL integer columns.
const MAX_REVISION = 2_147_483_647;

export function readRevisionNoteId(params: URLSearchParams): string | null {
  const values = params.getAll(NOTE_SEARCH_PARAM);
  const value = values[0]?.toLowerCase();
  if (values.length !== 1 || !value) return null;
  const compact = value.replaceAll("-", "");
  if (!/^[0-9a-f]{32}$/.test(compact)) return null;
  const uuid = [compact.slice(0, 8), compact.slice(8, 12), compact.slice(12, 16), compact.slice(16, 20), compact.slice(20)].join("-");
  return value === uuid || value === compact ? uuid : null;
}

export function readRevisionParam(params: URLSearchParams): number | null {
  const values = params.getAll(REVISION_SEARCH_PARAM);
  const value = values[0];
  if (values.length !== 1 || !value || !/^[1-9][0-9]*$/.test(value)) return null;
  const revision = Number(value);
  return revision <= MAX_REVISION ? revision : null;
}

export function buildNoteLink({ slug, boardId, noteId, revision }: NoteLinkReference): string {
  const base = boardId ? `/${slug}/boards/${boardId}/notes` : `/${slug}/notes`;
  const noteLink = `${base}?${NOTE_SEARCH_PARAM}=${encodeURIComponent(noteId)}`;
  return revision === undefined ? noteLink : `${noteLink}&${REVISION_SEARCH_PARAM}=${revision}`;
}
