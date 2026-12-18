// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useSyncExternalStore } from "react";
import { PRODUCT_NAME } from "@/components/brand/product-name";

export const TITLE_SEPARATOR = " · ";

// Most specific first, so a row of browser tabs still tells pages apart.
export function documentTitle(parts: readonly (string | undefined)[]): string {
  return [...parts.filter((part): part is string => Boolean(part)), PRODUCT_NAME].join(TITLE_SEPARATOR);
}

// `enabled: false` leaves the title to someone else (the not-found page owns
// it while the workspace has not resolved).
export function useDocumentTitle(parts: readonly (string | undefined)[], enabled = true) {
  const title = documentTitle(parts);
  useEffect(() => {
    if (enabled) document.title = title;
  }, [enabled, title]);
}

// An item open over a page (a card's sheet, a note) names the browser tab
// ahead of the page; the one opened last wins while several are open.
let openItems: readonly { name: string }[] = [];
const openItemListeners = new Set<() => void>();

function setOpenItems(next: readonly { name: string }[]) {
  openItems = next;
  openItemListeners.forEach((notify) => notify());
}

export function useOpenItemTitle(name: string | undefined) {
  useEffect(() => {
    if (!name) return;
    const entry = { name };
    setOpenItems([...openItems, entry]);
    return () => setOpenItems(openItems.filter((item) => item !== entry));
  }, [name]);
}

function subscribeToOpenItems(notify: () => void) {
  openItemListeners.add(notify);
  return () => openItemListeners.delete(notify);
}

export function useOpenItemName(): string | undefined {
  return useSyncExternalStore(subscribeToOpenItems, () => openItems.at(-1)?.name);
}
