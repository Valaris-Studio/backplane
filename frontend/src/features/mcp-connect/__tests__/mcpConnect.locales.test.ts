// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";
import ptBR from "@/i18n/locales/pt-BR.json";

// The consent page and the connected-agents settings: hand-written in every
// locale, plain, without exclamation marks, em dashes or en dashes, and with
// the catalogs' own words for workspace, board and card.

const LOCALES = { en, es, "pt-BR": ptBR } as Record<string, Record<string, unknown>>;
const SECTIONS = ["mcpConnect", "settings.mcpConnections"];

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

describe("remote MCP consent and connection copy", () => {
  it.each(SECTIONS)("%s exists in every locale with the same keys", (section) => {
    const english = [...leaves(at(en, section), section).keys()].sort();
    expect(english.length).toBeGreaterThan(0);
    for (const [locale, catalog] of Object.entries(LOCALES)) {
      expect([...leaves(at(catalog, section), section).keys()].sort(), locale).toEqual(english);
    }
  });

  it("translates every consent page string in es and pt-BR", () => {
    const english = leaves(at(en, "mcpConnect"), "mcpConnect");
    for (const locale of ["es", "pt-BR"]) {
      const translated = leaves(at(LOCALES[locale]!, "mcpConnect"), "mcpConnect");
      for (const [path, value] of english) {
        expect(translated.get(path), `${locale} copies en at ${path}`).not.toBe(value);
      }
    }
  });

  it.each(SECTIONS)("%s has no exclamation marks, em dashes or en dashes", (section) => {
    for (const [locale, catalog] of Object.entries(LOCALES)) {
      for (const [path, value] of leaves(at(catalog, section), section)) {
        expect(value, `${locale} ${path}`).not.toMatch(/[!¡—–]/);
      }
    }
  });

  it("names All boards the same way on the checkbox, in the instructions and in the list", () => {
    const allBoards = { en: "All boards", es: "Todos los tableros", "pt-BR": "Todos os quadros" };
    for (const [locale, phrase] of Object.entries(allBoards)) {
      const catalog = LOCALES[locale]!;
      for (const path of ["mcpConnect.allBoards", "settings.mcpConnections.allBoards"]) {
        expect(String(at(catalog, path)), `${locale} ${path}`).toMatch(new RegExp(`^${phrase}`));
      }
      for (const path of [
        "mcpConnect.chooseWorkspaces",
        "mcpConnect.chooseBoardsIn",
        "settings.mcpConnections.chooseWorkspaces",
        "settings.mcpConnections.chooseBoardsIn",
      ]) {
        expect(String(at(catalog, path)), `${locale} ${path}`).toContain(phrase);
      }
    }
  });

  it("names the resolution center as the app does, on the consent page and in the list", () => {
    for (const [locale, catalog] of Object.entries(LOCALES)) {
      const centerName = String(at(catalog, "resolution.title")).toLowerCase();
      for (const path of ["mcpConnect.readResolution", "settings.mcpConnections.readResolution"]) {
        expect(String(at(catalog, path)).toLowerCase(), `${locale} ${path}`).toContain(centerName);
      }
    }
  });

  it("uses the catalogs' words for workspace, board and card in es and pt-BR", () => {
    const words = {
      es: [/espacios? de trabajo/i, /tablero/i, /tarjeta/i],
      "pt-BR": [/espaços? de trabalho/i, /quadro/i, /cart(ã|õ)/i],
    } as const;
    for (const [locale, patterns] of Object.entries(words)) {
      const copy = SECTIONS.flatMap((section) => [...leaves(at(LOCALES[locale]!, section), section).values()])
        .join(" ")
        .replace(/\{\{\w+\}\}/g, "");
      for (const pattern of patterns) expect(copy, locale).toMatch(pattern);
      expect(copy, locale).not.toMatch(/\bworkspaces?\b|\bboards?\b|\bcards?\b/i);
    }
  });
});
