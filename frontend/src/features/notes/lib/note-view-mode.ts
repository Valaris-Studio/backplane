// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

export type NoteViewMode = "read" | "edit";

// How a note opens from the list or from a link. "read": the reading view, with Edit
// as its first control (one click, caret lands in the body). "edit": straight into the
// editor, as before the reading view. A note just created with "Create" always opens
// in the editor, whatever this says.
export const DEFAULT_NOTE_VIEW_MODE: NoteViewMode = "read";
