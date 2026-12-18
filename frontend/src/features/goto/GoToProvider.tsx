// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { focusMainContent } from "@/components/layout/main-content-id";
import { GoToContext } from "./go-to-context";
import { GoToPalette } from "./GoToPalette";
import { useGoToHotkey } from "./use-go-to-hotkey";

// `workspace` is the RESOLVED slug: the palette lists that workspace's boards,
// so it must never query a slug the workspace gate has not confirmed.
export function GoToProvider({ workspace, children }: { workspace?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  // The palette's input takes focus the moment it mounts, so keystrokes typed
  // right after the shortcut land in the search, not in the page. That puts
  // the input, not the opener, in the dialog's own restore slot; the opener is
  // kept here and given focus back on close.
  const returnFocusTo = useRef<HTMLElement | null>(null);
  const openGoTo = useCallback((opener?: HTMLElement) => {
    const focused = document.activeElement;
    returnFocusTo.current = opener ?? (focused instanceof HTMLElement ? focused : null);
    setOpen(true);
  }, []);
  const openFromShortcut = useCallback(() => openGoTo(), [openGoTo]);
  useGoToHotkey(!open, openFromShortcut);

  // After choosing a destination, focus belongs to the new page: the opener
  // may now be gone, or inside a drawer the navigation closed.
  const navigatedAway = useRef(false);
  const handleNavigate = useCallback(() => {
    navigatedAway.current = true;
  }, []);

  useEffect(() => {
    if (open) return;
    const opener = returnFocusTo.current;
    returnFocusTo.current = null;
    const focusPage = navigatedAway.current;
    navigatedAway.current = false;
    if (focusPage && focusMainContent()) return;
    opener?.focus();
  }, [open]);

  const value = useMemo(() => ({ openGoTo }), [openGoTo]);

  return (
    <GoToContext.Provider value={value}>
      {children}
      <GoToPalette open={open} onOpenChange={setOpen} onNavigate={handleNavigate} workspace={workspace} />
    </GoToContext.Provider>
  );
}
