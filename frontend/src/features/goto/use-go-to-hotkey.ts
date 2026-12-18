// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect } from "react";
import { hasOpenModal } from "@/features/kanban/hooks/use-create-card-hotkey";

// Read on every call (not cached at load) so it follows the platform the page
// actually runs on, and so tests can stand in for either.
export function isApplePlatform(): boolean {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}

// Cmd+K on Apple platforms, Ctrl+K elsewhere, and nothing else: on macOS
// Ctrl+K in a text field deletes to the end of the line, and it stays that.
export function isGoToShortcut(event: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">): boolean {
  const modifier = isApplePlatform() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  return modifier && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k";
}

export function goToAriaKeyshortcuts(): string {
  return isApplePlatform() ? "Meta+K" : "Control+K";
}

export function goToShortcutHint(): string {
  return isApplePlatform() ? "⌘K" : "Ctrl K";
}

// No editor in the product binds Mod-K (the TipTap link extension ships no
// shortcut and RichTextEditorImpl adds none), so the palette may open from a
// text field too. The guards that stay: a handler that already claimed the
// key keeps it, an IME composition and a held-down key are not a chord, and
// an open modal owns the keyboard.
export function useGoToHotkey(enabled: boolean, onTrigger: () => void) {
  useEffect(() => {
    if (!enabled) return;
    function handleKey(event: KeyboardEvent) {
      if (!isGoToShortcut(event) || event.defaultPrevented || event.isComposing || event.repeat || hasOpenModal()) return;
      event.preventDefault();
      onTrigger();
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [enabled, onTrigger]);
}
