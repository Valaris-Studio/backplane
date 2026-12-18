// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";
import ptBR from "@/i18n/locales/pt-BR.json";

type Catalog = { notifications: { prefs: unknown; browser: unknown } };

function stringsWithEmDash(node: unknown, path: string): string[] {
  if (typeof node === "string") return node.includes("—") ? [path] : [];
  if (node && typeof node === "object") {
    return Object.entries(node).flatMap(([key, value]) => stringsWithEmDash(value, `${path}.${key}`));
  }
  return [];
}

// Product copy carries no em dash; the preferences section is all product copy.
describe("notification preferences copy", () => {
  it.each([
    ["en", en],
    ["es", es],
    ["pt-BR", ptBR],
  ] as const)("has no em dash in %s", (_, catalog) => {
    const { prefs, browser } = (catalog as unknown as Catalog).notifications;
    expect([
      ...stringsWithEmDash(prefs, "notifications.prefs"),
      ...stringsWithEmDash(browser, "notifications.browser"),
    ]).toEqual([]);
  });

  it.each([
    ["en", en],
    ["es", es],
    ["pt-BR", ptBR],
  ] as const)("names a category's channel switch in %s", (_, catalog) => {
    const prefs = (catalog as unknown as { notifications: { prefs: { grid: Record<string, string> } } }).notifications
      .prefs;
    expect(prefs.grid.toggleLabel).toContain("{{category}}");
    expect(prefs.grid.toggleLabel).toContain("{{channel}}");
  });
});
