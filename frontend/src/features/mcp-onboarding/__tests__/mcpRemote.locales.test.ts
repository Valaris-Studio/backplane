// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";
import ptBR from "@/i18n/locales/pt-BR.json";

// The remote MCP copy: the wizard's remote path and the connected-agents
// settings. Hand-written in every locale, plain, with no exclamation marks and
// no em dashes, and with the catalogs' own words for board and card.

const LOCALES = { en, es, "pt-BR": ptBR } as Record<string, Record<string, unknown>>;

const SECTIONS = [
  "mcpOnboarding.remote",
  "settings.mcpConnections",
  "a11y.mcpOnboarding.remote",
  "a11y.settings.mcpConnections",
];

// Product names are the whole string here, and stay as they are.
const IDENTICAL_BY_DESIGN = new Set([
  "mcpOnboarding.remote.agents.codex-cli.label",
  "mcpOnboarding.remote.agents.claude-code.label",
]);

function at(catalog: Record<string, unknown>, path: string): unknown {
  return path.split(".").reduce<unknown>(
    (node, segment) => (node && typeof node === "object" ? (node as Record<string, unknown>)[segment] : undefined),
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

describe("remote MCP copy", () => {
  it.each(SECTIONS)("%s exists in every locale with the same keys", (section) => {
    const english = [...leaves(at(en, section), section).keys()].sort();
    expect(english.length).toBeGreaterThan(0);
    for (const [locale, catalog] of Object.entries(LOCALES)) {
      expect([...leaves(at(catalog, section), section).keys()].sort(), locale).toEqual(english);
    }
  });

  it.each(SECTIONS)("%s is translated in es and pt-BR", (section) => {
    const english = leaves(at(en, section), section);
    for (const locale of ["es", "pt-BR"]) {
      const translated = leaves(at(LOCALES[locale]!, section), section);
      for (const [path, value] of english) {
        if (IDENTICAL_BY_DESIGN.has(path)) continue;
        expect(translated.get(path), `${locale} copies en at ${path}`).not.toBe(value);
      }
    }
  });

  it.each(SECTIONS)("%s has no exclamation marks and no em dashes", (section) => {
    for (const [locale, catalog] of Object.entries(LOCALES)) {
      for (const [path, value] of leaves(at(catalog, section), section)) {
        expect(value, `${locale} ${path}`).not.toMatch(/[!¡—]/);
      }
    }
  });

  it("uses the catalogs' words for board and card", () => {
    const words = { es: [/tablero/i, /tarjeta/i], "pt-BR": [/quadro/i, /cart(ã|õ)/i] } as const;
    for (const [locale, patterns] of Object.entries(words)) {
      const copy = [...SECTIONS.flatMap((section) => [...leaves(at(LOCALES[locale]!, section), section).values()])].join(" ");
      for (const pattern of patterns) expect(copy, locale).toMatch(pattern);
      expect(copy, locale).not.toMatch(/\bboards?\b|\bcards?\b/i);
    }
  });
});
