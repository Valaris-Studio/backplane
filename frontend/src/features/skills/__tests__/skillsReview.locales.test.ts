// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";
import ptBr from "@/i18n/locales/pt-BR.json";
import { GUIDE_PROMPTS, GUIDE_PROSE } from "./skills-guide-copy";

// Copy added or corrected by the review of the skills frontend (H1, M2 to
// M5, L1 to L9, rulings 4 and 6 to 8). The component tests read it through
// the real catalog; this file pins where it lives, that es and pt-BR carry
// their own translation of the NEW English (not the English, not the old
// sentence), keep the placeholders, and use no em or en dash.
const EXPECTED_ENGLISH = {
  // H1: the leave-out panel.
  "skills.import.errors.tooLargeUnsized":
    "This skill is larger than {{limit}}, the most a skill can hold. Leave some files out to import the rest.",
  "skills.import.errors.leaveOutShowingLargest":
    "Showing the {{shown}} largest of {{total}} files.",
  "skills.import.errors.leaveOutShowingSome": "Showing {{shown}} of {{total}} files.",
  "skills.import.errors.leaveOutMoreNeeded":
    "Even without every file listed here, this skill is over the limit. Leave out what you can, and you will be asked to leave out more.",
  // M3: a file left out last time is gone upstream.
  "skills.import.errors.excludeGone":
    "Some files left out of the last import are no longer in the skill:",
  "skills.import.errors.continueImport": "Continue the import",
  // Ruling 4: codes the backend added after the frontend was written. Under
  // `errors.<code>`, where resolveApiErrorMessage looks a code up.
  "errors.upstream_check_superseded":
    "This skill changed while the check was running. Check again.",
  "errors.archived_skill_draft_kept":
    "This is the only version of an archived skill, so it cannot be discarded. Unarchive the skill first.",
  "errors.import_draft_discarded":
    "The draft was discarded while this import was running. Import it again.",
  // Ruling 6: an archived skill still reaches the boards bound to it.
  "skills.statusHelp.archived":
    "Hidden from lists. Boards already bound to it keep receiving it. It cannot be bound again until it is unarchived.",
  "skills.use.archived":
    "This skill is archived. Boards already bound to it keep receiving it, but it cannot be bound to another board until it is unarchived.",
  // M2 follow-up: an emptied slug is activated at the next number, not 1.
  "skills.catalog.detailNote":
    "Activating copies this skill into the workspace and publishes it. You can edit it afterwards.",
  "skills.catalog.activateHelp": "Copy this skill into the workspace and publish it.",
  // L3.
  "skills.import.review.keptNoRights":
    "Kept as a draft. Someone who can manage skills has to publish it.",
  // L5, L7 (the guide's own copy is pinned in skills-guide-copy.ts).
  "skills.guide.runs.loop.body": GUIDE_PROSE["runs.loop.body"],
  "skills.guide.prompts.installBoard": GUIDE_PROMPTS.installBoard,
  "skills.guide.prompts.installAll": GUIDE_PROMPTS.installAll,
  "skills.use.prompts.install":
    "Fetch the skill {{skill}} from workspace {{workspace}} with get_skill. For any file marked truncated or binary, call get_skill again with its file_path to get it whole. Write every file into your local skills folder unchanged.",
  // L15.
  "skills.guide.promptCopied": "Prompt copied.",
  // L9: a count that pluralizes.
  "skills.import.source.skillsCount_one": "{{count}} skill",
  "skills.import.source.skillsCount_other": "{{count}} skills",
} as const;

type CopyPath = keyof typeof EXPECTED_ENGLISH;
const COPY_PATHS = Object.keys(EXPECTED_ENGLISH) as CopyPath[];

// What es and pt-BR said before the English changed. Still holding one means
// the locale was never retranslated.
const STALE_TRANSLATIONS: Record<string, Partial<Record<CopyPath, string>>> = {
  es: {
    "skills.statusHelp.archived":
      "Oculta en las listas y ya no se envía a los tableros. Sus versiones se conservan y se puede desarchivar.",
    "skills.use.archived": "Esta habilidad está archivada. No se envía a los tableros.",
    "skills.catalog.detailNote":
      "Al activarla, esta habilidad se copia al espacio de trabajo como versión 1 publicada. Después puedes editarla.",
    "skills.catalog.activateHelp":
      "Copia esta habilidad al espacio de trabajo como versión 1 publicada.",
    "skills.guide.runs.loop.body":
      "Un agente de bucle solo puede proponer cuando el tablero lo permite: abre la configuración del bucle del tablero y activa Propuestas de habilidades.",
    "skills.guide.prompts.installBoard":
      "Lista las habilidades del tablero {{board}} en el espacio de trabajo {{workspace}} con list_skills, obtén cada una con get_skill y escribe cada archivo exactamente como llega en tu carpeta local de habilidades.",
    "skills.guide.prompts.installAll":
      "Lista las habilidades del espacio de trabajo {{workspace}} con list_skills, obtén cada una con get_skill y escribe cada archivo exactamente como llega en tu carpeta local de habilidades.",
    "skills.use.prompts.install":
      "Obtén la habilidad {{skill}} del espacio de trabajo {{workspace}} con get_skill y escribe cada archivo exactamente como llega en tu carpeta local de habilidades.",
  },
  "pt-BR": {
    "skills.statusHelp.archived":
      "Oculta nas listas e não é mais enviada aos quadros. Suas versões são mantidas e ela pode ser desarquivada.",
    "skills.use.archived": "Esta habilidade está arquivada. Ela não é enviada aos quadros.",
    "skills.catalog.detailNote":
      "Ao ativar, esta habilidade é copiada para o espaço de trabalho como versão 1 publicada. Depois você pode editá-la.",
    "skills.catalog.activateHelp":
      "Copia esta habilidade para o espaço de trabalho como versão 1 publicada.",
    "skills.guide.runs.loop.body":
      "Um agente de loop só pode propor quando o quadro permite: abra as configurações de loop do quadro e ative Propostas de habilidades.",
    "skills.guide.prompts.installBoard":
      "Liste as habilidades do quadro {{board}} no espaço de trabalho {{workspace}} com list_skills, busque cada uma com get_skill e grave cada arquivo exatamente como retornado na sua pasta local de habilidades.",
    "skills.guide.prompts.installAll":
      "Liste as habilidades do espaço de trabalho {{workspace}} com list_skills, busque cada uma com get_skill e grave cada arquivo exatamente como retornado na sua pasta local de habilidades.",
    "skills.use.prompts.install":
      "Busque a habilidade {{skill}} do espaço de trabalho {{workspace}} com get_skill e grave cada arquivo exatamente como retornado na sua pasta local de habilidades.",
  },
};

const catalogs: Record<string, unknown> = { en, es, "pt-BR": ptBr };
const LOCALES = Object.keys(catalogs);
const TRANSLATED_LOCALES = LOCALES.filter((locale) => locale !== "en");

function copyAt(locale: string, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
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

// A plural path is translated per CLDR category, not path for path.
function translatedPathsOf(locale: string, path: CopyPath): string[] {
  if (!/_(one|other)$/.test(path)) return [path];
  const stem = path.replace(/_(one|other)$/, "");
  const categories = new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
  return categories.map((category) => stem + "_" + category);
}

const everyLocaleAndPath = LOCALES.flatMap((locale) =>
  COPY_PATHS.map((path) => ({ locale, path })),
);
const everyTranslatedLocaleAndPath = TRANSLATED_LOCALES.flatMap((locale) =>
  COPY_PATHS.filter((path) => !path.endsWith("_one")).map((path) => ({ locale, path })),
);

describe("skills review copy", () => {
  it.each(COPY_PATHS)("en %s is the agreed copy", (path) => {
    expect(copyAt("en", path)).toBe(EXPECTED_ENGLISH[path]);
  });

  it.each(everyLocaleAndPath)("$locale has non-empty $path", ({ locale, path }) => {
    for (const translatedPath of translatedPathsOf(locale, path)) {
      const value = copyAt(locale, translatedPath);
      expect(value, `${locale} missing ${translatedPath}`).toBeTypeOf("string");
      expect((value as string).trim().length).toBeGreaterThan(0);
    }
  });

  it.each(everyTranslatedLocaleAndPath)(
    "$locale $path is translated, not the English string",
    ({ locale, path }) => {
      for (const translatedPath of translatedPathsOf(locale, path)) {
        expect(copyAt(locale, translatedPath)).not.toBe(EXPECTED_ENGLISH[path]);
      }
    },
  );

  it.each(
    Object.entries(STALE_TRANSLATIONS).flatMap(([locale, staleByPath]) =>
      Object.entries(staleByPath).map(([path, stale]) => ({ locale, path, stale })),
    ),
  )("$locale $path is retranslated from the new English", ({ locale, path, stale }) => {
    expect(copyAt(locale, path)).not.toBe(stale);
  });

  it.each(everyTranslatedLocaleAndPath)(
    "$locale $path keeps the English placeholders",
    ({ locale, path }) => {
      for (const translatedPath of translatedPathsOf(locale, path)) {
        const value = copyAt(locale, translatedPath);
        expect(value, `${locale} missing ${translatedPath}`).toBeTypeOf("string");
        expect(placeholders(value as string)).toEqual(placeholders(EXPECTED_ENGLISH[path]));
      }
    },
  );

  it.each(everyLocaleAndPath)("$locale $path uses no em or en dash", ({ locale, path }) => {
    for (const translatedPath of translatedPathsOf(locale, path)) {
      const value = copyAt(locale, translatedPath);
      expect(value, `${locale} missing ${translatedPath}`).toBeTypeOf("string");
      expect(value as string).not.toMatch(/[—–]/);
    }
  });
});

describe("skills review plurals (L8, L9)", () => {
  it.each(LOCALES)("%s no longer has a bare skills.import.source.skillsCount", (locale) => {
    expect(copyAt(locale, "skills.import.source.skillsCount")).toBeUndefined();
  });

  // es and pt-BR read "1 binarios" / "1 binários" from a key with no plural.
  it.each(LOCALES)(
    "%s counts binary files with plural forms, the singular differing where the language needs it",
    (locale) => {
      expect(copyAt(locale, "skills.import.review.files.binary")).toBeUndefined();
      const categories = new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
      for (const category of categories) {
        const value = copyAt(locale, "skills.import.review.files.binary_" + category);
        expect(value, `${locale} missing binary_${category}`).toBeTypeOf("string");
        expect(placeholders(value as string)).toEqual(["count"]);
      }
      if (locale !== "en") {
        expect(copyAt(locale, "skills.import.review.files.binary_one")).not.toBe(
          copyAt(locale, "skills.import.review.files.binary_other"),
        );
      }
    },
  );

  it("keeps the English binary count as it reads today", () => {
    expect(copyAt("en", "skills.import.review.files.binary_one")).toBe(", {{count}} binary");
    expect(copyAt("en", "skills.import.review.files.binary_other")).toBe(", {{count}} binary");
  });

  it.each(TRANSLATED_LOCALES)("%s counts one skill differently from several", (locale) => {
    expect(copyAt(locale, "skills.import.source.skillsCount_one")).not.toBe(
      copyAt(locale, "skills.import.source.skillsCount_other"),
    );
  });
});
