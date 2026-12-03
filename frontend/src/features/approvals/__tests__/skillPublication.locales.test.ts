// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";
import ptBr from "@/i18n/locales/pt-BR.json";

// Skill publication rows in the approvals inbox (spec 7.6, section 11). The
// inbox hides Decide from people without skill rights and tells them why, so
// a missing or stale translation leaves them with no reason, or with the old
// tooltip that quoted an internal risk score ("Base 60").
const EXPECTED_ENGLISH = {
  "approvals.category.skill_publication": "Skill publication",
  "approvals.skillPublication.needsRights":
    "Needs someone who can manage skills",
  "approvals.skillPublication.openSkill": "Open skill",
  "approvals.skillPublication.noLongerAllowed":
    "You can no longer decide skill publications in this workspace.",
  "ui.tooltips.approvals.category.skill_publication.summary":
    "An agent proposed a new version of a skill. Publishing changes what agents are taught, so a person always decides.",
} as const;

type CopyKey = keyof typeof EXPECTED_ENGLISH;
const COPY_KEYS = Object.keys(EXPECTED_ENGLISH) as CopyKey[];
const TOOLTIP_SUMMARY: CopyKey =
  "ui.tooltips.approvals.category.skill_publication.summary";

const STALE_TOOLTIP_SUMMARY: Record<string, string> = {
  es: "Un agente de loop propuso publicar una nueva versión de una habilidad. Base 60: una habilidad publicada cambia lo que se enseña a cada sesión de agente futura de este espacio de trabajo, así que nunca puede aprobarse automáticamente.",
  "pt-BR":
    "Um agente de loop propôs publicar uma nova versão de habilidade. Base 60: uma habilidade publicada muda o que toda sessão de agente futura deste espaço de trabalho aprende, então ela nunca pode ser aprovada automaticamente.",
};

const catalogs: Record<string, unknown> = { en, es, "pt-BR": ptBr };
const LOCALES = Object.keys(catalogs);
const TRANSLATED_LOCALES = LOCALES.filter((locale) => locale !== "en");

function copyAt(locale: string, key: string): unknown {
  return key.split(".").reduce<unknown>(
    (node, segment) =>
      node && typeof node === "object"
        ? (node as Record<string, unknown>)[segment]
        : undefined,
    catalogs[locale],
  );
}

const everyLocaleAndKey = LOCALES.flatMap((locale) =>
  COPY_KEYS.map((key) => ({ locale, key })),
);

describe("skill publication approval locales", () => {
  it.each(everyLocaleAndKey)("$locale has non-empty $key", ({ locale, key }) => {
    const value = copyAt(locale, key);

    expect(value, `${locale} missing ${key}`).toBeTypeOf("string");
    expect((value as string).trim().length).toBeGreaterThan(0);
  });

  it.each(COPY_KEYS)("en %s is the agreed copy", (key) => {
    expect(copyAt("en", key)).toBe(EXPECTED_ENGLISH[key]);
  });

  it.each(
    TRANSLATED_LOCALES.flatMap((locale) =>
      COPY_KEYS.map((key) => ({ locale, key })),
    ),
  )("$locale $key is translated, not the English string", ({ locale, key }) => {
    expect(copyAt(locale, key)).not.toBe(EXPECTED_ENGLISH[key]);
  });

  it.each(everyLocaleAndKey)(
    "$locale $key uses no em or en dash",
    ({ locale, key }) => {
      const value = copyAt(locale, key);

      expect(value).toBeTypeOf("string");
      expect(value as string).not.toMatch(/[—–]/);
    },
  );

  it.each(TRANSLATED_LOCALES)(
    "%s tooltip summary is retranslated from the new English",
    (locale) => {
      expect(copyAt(locale, TOOLTIP_SUMMARY)).not.toBe(
        STALE_TOOLTIP_SUMMARY[locale],
      );
    },
  );

  it.each(LOCALES)(
    "%s tooltip summary quotes no internal risk score",
    (locale) => {
      const value = copyAt(locale, TOOLTIP_SUMMARY);

      expect(value).toBeTypeOf("string");
      expect(value as string).not.toMatch(/\d/);
    },
  );
});
