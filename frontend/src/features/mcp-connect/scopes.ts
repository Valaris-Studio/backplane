// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

export const BOARDS_READ = "boards:read";
export const NOTES_WRITE = "notes:write";
export const CARDS_WRITE = "cards:write";
// A read of the person's own resolution center: every role may grant it.
export const RESOLUTION_READ = "resolution:read";
// Every role may grant it; sending works only where the role allows changes.
export const DECISIONS_REQUEST = "decisions:request";
export const OFFLINE_ACCESS = "offline_access";

export type WriteScope = typeof NOTES_WRITE | typeof CARDS_WRITE;
