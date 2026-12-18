// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";
import ptBR from "@/i18n/locales/pt-BR.json";

// The MCP update copy: the key row in Settings, its copy button's name, the
// notification and its preferences label. Hand-written in every locale, in the
// same key order, plain, with no exclamation marks, em dashes or en dashes,
// and with every placeholder kept.

const LOCALES = { en, es, "pt-BR": ptBR } as Record<string, Record<string, unknown>>;

const PATHS = [
  "settings.apiKeyMcp",
  "a11y.settings.copyMcpUpdateMessage",
  "notifications.category.mcp_update_available",
  "notifications.prefs.category.mcp_update_available",
];

function at(catalog: Record<string, unknown>, path: string): unknown {
  return path.split(".").reduce<unknown>(
    (node, segment) =>
      node && typeof node === "object" ? (node as Record<string, unknown>)[segment] : undefined,
    catalog,
  );
}

function leaves(node: unknown, path: string, out: Map<string, string> = new Map()) {
  if (typeof node === "string") out.set(path, node);
  else if (node && typeof node === "object") {
    for (const [key, child] of Object.entries(node)) leaves(child, `${path}.${key}`, out);
  }
  return out;
}

function placeholders(value: string): string[] {
  return [...value.matchAll(/\{\{[^{}]+\}\}/g)].map((match) => match[0]).sort();
}

describe("MCP update copy", () => {
  it.each(PATHS)("%s has the same keys in the same order in every locale", (path) => {
    const english = [...leaves(at(en, path), path).keys()];
    expect(english.length).toBeGreaterThan(0);
    for (const [locale, catalog] of Object.entries(LOCALES)) {
      expect([...leaves(at(catalog, path), path).keys()], locale).toEqual(english);
    }
  });

  it.each(PATHS)("%s is translated in es and pt-BR with the same placeholders", (path) => {
    const english = leaves(at(en, path), path);
    for (const locale of ["es", "pt-BR"]) {
      const translated = leaves(at(LOCALES[locale]!, path), path);
      for (const [leaf, value] of english) {
        const localized = translated.get(leaf) ?? "";
        expect(localized, `${locale} copies en at ${leaf}`).not.toBe(value);
        expect(placeholders(localized), `${locale} ${leaf}`).toEqual(placeholders(value));
      }
    }
  });

  it.each(PATHS)("%s has no exclamation marks, em dashes or en dashes", (path) => {
    for (const [locale, catalog] of Object.entries(LOCALES)) {
      for (const [leaf, value] of leaves(at(catalog, path), path)) {
        expect(value, `${locale} ${leaf}`).not.toMatch(/[!¡—–]/);
      }
    }
  });

  it("keeps the version numbers exactly as written", () => {
    for (const [locale, catalog] of Object.entries(LOCALES)) {
      const unreported = at(catalog, "settings.apiKeyMcp.serverVersionUnreported") as string;
      expect(unreported, locale).toContain("0.10.5");
      const body = at(
        catalog,
        "notifications.category.mcp_update_available.bodyUnreported",
      ) as string;
      expect(body, locale).toContain("0.10.5");
    }
  });
});
