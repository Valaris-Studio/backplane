// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { decisionBoard, decisionLink } from "@/features/resolution/decision-links";
import { apiKeysDialogRoute } from "@/features/settings/utils/api-keys-dialog-link";
import type { NotificationLink } from "../api/notifications-api";

/**
 * Resolve a notification's `link` to an in-app route. A `kind:"card"` link
 * deep-links to the board with `?card=<id>` — the board route already opens
 * the matching card from that query param (see App.tsx SearchPreservingNavigate).
 *
 * `fallbackSlug` is the workspace the inbox is currently scoped to; the link's
 * own `workspace_slug` wins when present (the all-workspaces rollup shows rows
 * from other workspaces, so each row must route to its OWN workspace).
 *
 * Returns null when the link can't be resolved to a navigable route yet
 * (missing ids, or a `kind` with no FE destination) — callers hide the CTA.
 */
export function linkToRoute(
  link: NotificationLink | null | undefined,
  fallbackSlug?: string,
): string | null {
  if (!link) return null;
  const slug = link.workspace_slug ?? fallbackSlug;
  if (!slug) return null;
  // Persisted slugs also reach location.assign through browser notifications.
  const workspacePath = `/${encodeURIComponent(slug)}`;

  switch (link.kind) {
    case "decision": {
      const board = decisionBoard(link.board_id, link.source_scope);
      if (board === undefined || !link.question_id) return null;
      if (board === null && !link.workspace_slug) return null;
      const inbox = new URLSearchParams();
      if (fallbackSlug) inbox.set("scope", fallbackSlug);
      return decisionLink(slug, board, link.question_id, inbox);
    }
    case "card": {
      if (!link.board_id) return null;
      const base = `${workspacePath}/boards/${link.board_id}`;
      return link.card_id ? `${base}?card=${link.card_id}` : base;
    }
    case "board": {
      if (!link.board_id) return null;
      return `${workspacePath}/boards/${link.board_id}`;
    }
    case "note": {
      // Board-scoped notes live under the board's notes tab; workspace-scoped
      // notes (no board_id) under the workspace notes page. Both pass ?note=<id>
      // so the NoteList opens the matching note. No note_id → unresolvable.
      if (!link.note_id) return null;
      const base = link.board_id
        ? `${workspacePath}/boards/${link.board_id}/notes`
        : `${workspacePath}/notes`;
      return `${base}?note=${link.note_id}`;
    }
    case "approval":
      return `${workspacePath}/approvals`;
    case "settings_api_keys":
      return apiKeysDialogRoute(workspacePath);
    case "workspace":
      return workspacePath;
    default:
      return null;
  }
}

// An MCP update always leads to the person's API keys, whatever link shape
// was stored with it: the row there carries the prompt that applies it.
export function notificationRoute(
  notification: { category?: string; link?: NotificationLink | null },
  fallbackSlug?: string,
): string | null {
  if (notification.category === "mcp_update_available") {
    return linkToRoute(
      { kind: "settings_api_keys", workspace_slug: notification.link?.workspace_slug },
      fallbackSlug,
    );
  }
  return linkToRoute(notification.link, fallbackSlug);
}
