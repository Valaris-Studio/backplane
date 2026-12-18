// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// The shell's main region: the skip link's target, and where focus goes after
// a navigation that started in a layer that has since closed.
export const MAIN_CONTENT_ID = "main-content";

// False where no shell main region exists, so the caller can fall back.
export function focusMainContent(): boolean {
  const main = document.getElementById(MAIN_CONTENT_ID);
  main?.focus();
  return main !== null;
}

// The skip link's target: the shell's main region, else the page's own
// <main> (the global bar's pages build their own). tabIndex -1 lets it take
// focus without becoming a Tab stop, so the next Tab starts inside it.
export function focusPageMain(): boolean {
  if (focusMainContent()) return true;
  const main = document.querySelector("main");
  if (!main) return false;
  if (!main.hasAttribute("tabindex")) main.tabIndex = -1;
  main.focus();
  return true;
}
