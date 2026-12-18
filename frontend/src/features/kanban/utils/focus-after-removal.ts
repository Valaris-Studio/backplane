// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// Frames (about three seconds) to wait for the card to leave the DOM: an
// optimistic move renders a beat after the menu closes, a delete only once
// the server confirms it.
const REMOVAL_WAIT_FRAMES = 180;

function cardRootById(cardId: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>("[data-card-root]")].find(
    (element) => element.dataset.cardId === cardId,
  );
}

function focusTargetOf(card: HTMLElement | undefined): HTMLElement | null {
  return card?.querySelector<HTMLElement>("[data-card-title-link]") ?? null;
}

/**
 * When a card leaves its column (moved away or deleted), focus goes to the
 * next card in that column, else the previous one, else the column's Add
 * card, never to the page body. Call it before the card leaves.
 */
export function keepFocusWhenCardLeaves(cardId: string): void {
  const leaving = cardRootById(cardId);
  const column = leaving?.closest<HTMLElement>("[data-kanban-column]");
  if (!leaving || !column) return;
  const siblings = [...column.querySelectorAll<HTMLElement>("[data-card-root]")];
  const index = siblings.indexOf(leaving);
  const nextId = siblings[index + 1]?.dataset.cardId;
  const previousId = siblings[index - 1]?.dataset.cardId;

  let framesLeft = REMOVAL_WAIT_FRAMES;
  const settle = () => {
    const stillThere = leaving.isConnected && column.contains(leaving);
    if (stillThere) {
      if (framesLeft > 0) {
        framesLeft -= 1;
        window.requestAnimationFrame(settle);
      }
      return;
    }
    const active = document.activeElement;
    // Focus that already lives somewhere else was put there by the person.
    const focusWasLost = !active || active === document.body || !active.isConnected || leaving.contains(active);
    if (!focusWasLost) return;
    const target =
      focusTargetOf(nextId ? cardRootById(nextId) : undefined)
      ?? focusTargetOf(previousId ? cardRootById(previousId) : undefined)
      ?? column.querySelector<HTMLElement>("[data-add-card]");
    target?.focus();
  };
  window.requestAnimationFrame(settle);
}
