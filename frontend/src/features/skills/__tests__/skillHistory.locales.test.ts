// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";
import ptBr from "@/i18n/locales/pt-BR.json";

// Restore republishes old instructions to every board following the latest
// version. A missed translation ships silently (i18next falls back to
// English), and vague copy here misstates what agents are about to be taught.
const EXPECTED_ENGLISH = {
  "history.title": "History",
  "history.versionLabel": "Version {{version}}",
  "history.empty": "No versions yet.",
  "history.loadError": "History could not be loaded. Try again.",
  "history.loadMore": "Load older versions",
  "history.unknownActor": "Unknown author",
  "history.method.signedIn": "Signed in",
  "history.method.apiKey": "API key",
  "history.restoredFrom": "Restored from version {{version}}",
  "history.viewChanges": "View changes",
  "history.diff.title": "Changes in version {{version}}",
  "history.diff.comparedWith": "Compared with version {{version}}",
  "history.diff.firstVersion":
    "This is the first version. There is no earlier version to compare it with.",
  "history.diff.noChanges": "No file changes between these versions.",
  "history.diff.loadError": "Changes could not be loaded. Try again.",
  "history.diff.added": "Added",
  "history.diff.removed": "Removed",
  "history.diff.modified": "Modified",
  "history.diff.madeExecutable": "Marked as executable.",
  "history.diff.madeNotExecutable": "No longer marked as executable.",
  "history.restore.action": "Restore",
  "history.restore.title": "Restore version {{version}}?",
  "history.restore.description":
    "The content of version {{version}} becomes a new published version. Boards that follow the latest version will get it. Boards pinned to a specific version do not change.",
  "history.restore.reasonLabel": "Reason (optional)",
  "history.restore.confirm": "Restore version",
  "history.restore.alreadyCurrent":
    "Version {{version}} is already the current version. Nothing changed.",
  "boardSection.pinnedUnpublished":
    "Pinned to v{{version}}, which is not published. Agents on this board are not receiving this skill.",
} as const;

type CopyKey = keyof typeof EXPECTED_ENGLISH;
const COPY_KEYS = Object.keys(EXPECTED_ENGLISH) as CopyKey[];

const catalogs: Record<string, unknown> = { en, es, "pt-BR": ptBr };
const LOCALES = Object.keys(catalogs);
const TRANSLATED_LOCALES = LOCALES.filter((locale) => locale !== "en");

function skillsCopy(locale: string, key: string): unknown {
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
const everyTranslatedLocaleAndKey = TRANSLATED_LOCALES.flatMap((locale) =>
  COPY_KEYS.map((key) => ({ locale, key })),
);

describe("skill history and restore locales", () => {
  it.each(everyLocaleAndKey)(
    "$locale has non-empty skills.$key",
    ({ locale, key }) => {
      const value = skillsCopy(locale, key);

      expect(value, `${locale} missing skills.${key}`).toBeTypeOf("string");
      expect((value as string).trim().length).toBeGreaterThan(0);
    },
  );

  it.each(COPY_KEYS)("en skills.%s is the agreed copy", (key) => {
    expect(skillsCopy("en", key)).toBe(EXPECTED_ENGLISH[key]);
  });

  it.each(everyTranslatedLocaleAndKey)(
    "$locale skills.$key is translated, not the English string",
    ({ locale, key }) => {
      const translated = skillsCopy(locale, key);

      expect(translated).toBeTypeOf("string");
      expect(translated).not.toBe(EXPECTED_ENGLISH[key]);
    },
  );

  it.each(everyTranslatedLocaleAndKey)(
    "$locale skills.$key keeps the placeholders of the English copy",
    ({ locale, key }) => {
      const translated = skillsCopy(locale, key);

      expect(translated).toBeTypeOf("string");
      expect(placeholders(translated as string)).toEqual(
        placeholders(EXPECTED_ENGLISH[key]),
      );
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

  it("does not leak wire identifiers into any locale's copy", () => {
    for (const locale of LOCALES) {
      for (const key of COPY_KEYS) {
        const value = skillsCopy(locale, key);
        expect(value).toBeTypeOf("string");
        expect(value as string).not.toMatch(
          /api_key|authentication_method|resolved_version|pinned_version|from_version|to_version/,
        );
      }
    }
  });

  // The confirmation is the last thing read before agents on other boards
  // start receiving old instructions: in every language it must name the
  // version and mention boards.
  it.each(LOCALES)(
    "%s restore description names the version and the boards affected",
    (locale) => {
      const description = skillsCopy(locale, "history.restore.description");

      expect(description).toBeTypeOf("string");
      expect(description as string).toMatch(/\{\{\s*version\s*\}\}/);
      expect(description as string).toMatch(/boards|tableros|quadros/i);
    },
  );

  it.each(LOCALES)(
    "%s pinned-unpublished copy names the pinned version",
    (locale) => {
      const copy = skillsCopy(locale, "boardSection.pinnedUnpublished");

      expect(copy).toBeTypeOf("string");
      expect(copy as string).toMatch(/\{\{\s*version\s*\}\}/);
    },
  );
});
