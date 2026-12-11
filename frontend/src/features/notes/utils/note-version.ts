// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Note } from "@/types/note";

export function isNewerNote(current: Note, saved: Note): boolean {
  // History revisions order committed edits, including those within one millisecond.
  if (current.history_revision != null && saved.history_revision != null &&
      current.history_revision !== saved.history_revision)
    return current.history_revision > saved.history_revision;
  return Date.parse(current.updated_at) > Date.parse(saved.updated_at);
}
