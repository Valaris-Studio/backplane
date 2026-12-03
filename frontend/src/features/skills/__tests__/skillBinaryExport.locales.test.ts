// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";
import ptBr from "@/i18n/locales/pt-BR.json";

// A missed translation ships silently: i18next falls back to English.
const EXPECTED_COPY = {
  "binary.title": {
    en: "Binary files",
    es: "Archivos binarios",
    "pt-BR": "Arquivos binários",
  },
  "binary.download": { en: "Download", es: "Descargar", "pt-BR": "Baixar" },
  "binary.downloadLabel": {
    en: "Download {{path}}",
    es: "Descargar {{path}}",
    "pt-BR": "Baixar {{path}}",
  },
  "binary.remove": { en: "Remove", es: "Quitar", "pt-BR": "Remover" },
  "binary.removeLabel": {
    en: "Remove {{path}}",
    es: "Quitar {{path}}",
    "pt-BR": "Remover {{path}}",
  },
  "history.diff.binaryChanged": {
    en: "Binary file changed ({{before}} to {{after}})",
    es: "Archivo binario modificado ({{before}} a {{after}})",
    "pt-BR": "Arquivo binário alterado ({{before}} para {{after}})",
  },
  "history.diff.binaryAdded": {
    en: "Binary file added ({{size}})",
    es: "Archivo binario agregado ({{size}})",
    "pt-BR": "Arquivo binário adicionado ({{size}})",
  },
  "history.diff.binaryRemoved": {
    en: "Binary file removed ({{size}})",
    es: "Archivo binario eliminado ({{size}})",
    "pt-BR": "Arquivo binário removido ({{size}})",
  },
  "export.downloadZip": {
    en: "Download .zip",
    es: "Descargar .zip",
    "pt-BR": "Baixar .zip",
  },
  "export.downloadZipLabel": {
    en: "Download .zip of version {{version}}",
    es: "Descargar .zip de la versión {{version}}",
    "pt-BR": "Baixar .zip da versão {{version}}",
  },
} as const;

type CopyKey = keyof typeof EXPECTED_COPY;
type Locale = "en" | "es" | "pt-BR";
const COPY_KEYS = Object.keys(EXPECTED_COPY) as CopyKey[];

const catalogs: Record<Locale, unknown> = { en, es, "pt-BR": ptBr };
const LOCALES = Object.keys(catalogs) as Locale[];

function skillsCopy(locale: Locale, key: string): unknown {
  return ["skills", ...key.split(".")].reduce<unknown>(
    (node, segment) =>
      node && typeof node === "object"
        ? (node as Record<string, unknown>)[segment]
        : undefined,
    catalogs[locale],
  );
}

function placeholders(copy: string) {
  return [...copy.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort();
}

const everyLocaleAndKey = LOCALES.flatMap((locale) =>
  COPY_KEYS.map((key) => ({ locale, key })),
);

describe("skill binary files and zip export locales", () => {
  it.each(everyLocaleAndKey)(
    "$locale skills.$key is the agreed copy",
    ({ locale, key }) => {
      expect(skillsCopy(locale, key)).toBe(EXPECTED_COPY[key][locale]);
    },
  );

  it.each(everyLocaleAndKey)(
    "$locale skills.$key uses no em or en dash",
    ({ locale, key }) => {
      const value = skillsCopy(locale, key);

      expect(value).toBeTypeOf("string");
      expect(value as string).not.toMatch(/[—–]/);
    },
  );

  it.each(everyLocaleAndKey)(
    "$locale skills.$key keeps the placeholders of the English copy",
    ({ locale, key }) => {
      const value = skillsCopy(locale, key);

      expect(value).toBeTypeOf("string");
      expect(placeholders(value as string)).toEqual(
        placeholders(EXPECTED_COPY[key].en),
      );
    },
  );

  // The visible label has to be the start of the accessible name, so speech
  // users can say what they see.
  it.each(LOCALES)("%s accessible names start with the visible label", (locale) => {
    for (const [visible, label] of [
      ["binary.download", "binary.downloadLabel"],
      ["binary.remove", "binary.removeLabel"],
      ["export.downloadZip", "export.downloadZipLabel"],
    ]) {
      const visibleCopy = skillsCopy(locale, visible!);
      expect(visibleCopy).toBeTypeOf("string");
      expect(skillsCopy(locale, label!)).toMatch(
        new RegExp("^" + (visibleCopy as string).replace(".", "\\.")),
      );
    }
  });
});
