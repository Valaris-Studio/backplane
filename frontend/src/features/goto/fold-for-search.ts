// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// "Resolución", "resolucion" and "RESOLUCIÓN" all fold to "resolucion":
// NFD splits each accented letter into base + combining mark, \p{M} drops the mark.
export function foldForSearch(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase().trim();
}

export function matchesSearch(candidate: string, foldedQuery: string): boolean {
  return foldedQuery === "" || foldForSearch(candidate).includes(foldedQuery);
}
