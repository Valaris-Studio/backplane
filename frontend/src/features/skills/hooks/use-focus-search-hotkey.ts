// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, type RefObject } from "react";
import {
  hasOpenModal,
  isTypingTarget,
} from "@/features/kanban/hooks/use-create-card-hotkey";

export const FOCUS_SEARCH_HOTKEY = "/";

export function useFocusSearchHotkey(
  searchInputRef: RefObject<HTMLInputElement | null>,
) {
  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.key !== FOCUS_SEARCH_HOTKEY) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTypingTarget(event.target) || hasOpenModal()) return;
      const searchInput = searchInputRef.current;
      if (!searchInput) return;
      // Without this the slash is typed into the box it just focused.
      event.preventDefault();
      searchInput.focus();
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [searchInputRef]);
}
