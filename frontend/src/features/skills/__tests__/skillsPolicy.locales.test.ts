// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";
import ptBr from "@/i18n/locales/pt-BR.json";

// The skills policy select is a permission decision made by a workspace
// owner. A missed translation ships silently (i18next falls back to English),
// and loose copy here misstates who can change what agents are taught.
const POLICY_KEYS = [
  "title",
  "description",
  "options.reviewed",
  "options.trusted_team",
  "hints.reviewed",
  "hints.trusted_team",
  "help",
  "adminOnly",
  "saveError",
] as const;

// Under trusted_team a member's change takes effect without anyone signing it
// off, so the option label must not suggest a review or approval step exists.
// The trusted_team HINT is exempt: it says members approve what agents
// propose, which is the members being the approvers, not being reviewed.
const TRUSTED_TEAM_KEYS = ["options.trusted_team"];
const IMPLIES_HUMAN_REVIEW = /review|approv|revis|aprob|aprov/i;

const EXPECTED_ENGLISH: Record<(typeof POLICY_KEYS)[number], string> = {
  title: "Who can manage skills",
  description:
    "Choose who can create, publish, archive and bind skills, and approve what agents propose.",
  "options.reviewed": "Admins and owners only",
  "options.trusted_team": "Members, admins and owners",
  // Members may import under both levels (`import_skill` is member-gated, not
  // policy-gated); the draft waits for someone who may publish.
  "hints.reviewed":
    "Admins and owners manage skills. Members can read skills and import drafts, which an admin or owner has to publish. Viewers can only read.",
  "hints.trusted_team":
    "Members also create, publish, archive and bind skills, and approve what agents propose. Viewers can only read.",
  // A runner's `save_skill` always lands as a proposal (`pending_review`).
  help: "Agents never publish on their own under either setting. What a runner saves always waits for a person who can manage skills.",
  adminOnly: "Only admins and owners can change this setting.",
  saveError: "Could not save this setting. Try again.",
};

// The translations these keys carried before the copy was rewritten. A locale
// that still holds one of them states the old, wrong rights (members could
// not import) even though it is not the English string.
const STALE_TRANSLATIONS: Record<string, Record<string, string>> = {
  es: {
    description:
      "Elige quién puede crear, publicar, archivar y vincular habilidades en este espacio de trabajo.",
    "hints.reviewed":
      "Los miembros y lectores pueden leer las habilidades. Solo los admins y propietarios pueden cambiarlas.",
    "hints.trusted_team":
      "Los miembros pueden crear, publicar, archivar y vincular habilidades por su cuenta. Los lectores solo pueden leerlas.",
  },
  "pt-BR": {
    description:
      "Escolha quem pode criar, publicar, arquivar e vincular habilidades neste espaço de trabalho.",
    "hints.reviewed":
      "Membros e visualizadores podem ler as habilidades. Somente administradores e proprietários podem alterá-las.",
    "hints.trusted_team":
      "Os membros podem criar, publicar, arquivar e vincular habilidades por conta própria. Os visualizadores só podem lê-las.",
  },
};

const IMPORT_WORD = /import/i;
const DRAFT_WORD = /draft|borrador|rascunho/i;

const catalogs: Record<string, unknown> = { en, es, "pt-BR": ptBr };
const LOCALES = Object.keys(catalogs);
const TRANSLATED_LOCALES = LOCALES.filter((locale) => locale !== "en");

function policyCopy(locale: string, key: string): unknown {
  return ["skills", "policy", ...key.split(".")].reduce<unknown>(
    (node, segment) =>
      node && typeof node === "object"
        ? (node as Record<string, unknown>)[segment]
        : undefined,
    catalogs[locale],
  );
}

const everyLocaleAndKey = LOCALES.flatMap((locale) =>
  POLICY_KEYS.map((key) => ({ locale, key })),
);

describe("skills policy locales", () => {
  it.each(everyLocaleAndKey)(
    "$locale has non-empty skills.policy.$key",
    ({ locale, key }) => {
      const value = policyCopy(locale, key);

      expect(value, `${locale} missing skills.policy.${key}`).toBeTypeOf(
        "string",
      );
      expect((value as string).trim().length).toBeGreaterThan(0);
    },
  );

  it.each(POLICY_KEYS)("en skills.policy.%s is the agreed copy", (key) => {
    expect(policyCopy("en", key)).toBe(EXPECTED_ENGLISH[key]);
  });

  it.each(
    TRANSLATED_LOCALES.flatMap((locale) =>
      POLICY_KEYS.map((key) => ({ locale, key })),
    ),
  )(
    "$locale skills.policy.$key is translated, not the English string",
    ({ locale, key }) => {
      const translated = policyCopy(locale, key);

      expect(translated).toBeTypeOf("string");
      expect(translated).not.toBe(EXPECTED_ENGLISH[key]);
    },
  );

  it.each(everyLocaleAndKey)(
    "$locale skills.policy.$key uses no em or en dash",
    ({ locale, key }) => {
      const value = policyCopy(locale, key);

      expect(value).toBeTypeOf("string");
      expect(value as string).not.toMatch(/[—–]/);
    },
  );

  it.each(
    LOCALES.flatMap((locale) =>
      TRUSTED_TEAM_KEYS.map((key) => ({ locale, key })),
    ),
  )(
    "$locale skills.policy.$key does not imply a human review step",
    ({ locale, key }) => {
      const value = policyCopy(locale, key);

      expect(value).toBeTypeOf("string");
      expect(value as string).not.toMatch(IMPLIES_HUMAN_REVIEW);
    },
  );

  it.each(
    Object.entries(STALE_TRANSLATIONS).flatMap(([locale, staleByKey]) =>
      Object.entries(staleByKey).map(([key, stale]) => ({ locale, key, stale })),
    ),
  )(
    "$locale skills.policy.$key is retranslated from the new English, not the old copy",
    ({ locale, key, stale }) => {
      expect(policyCopy(locale, key)).not.toBe(stale);
    },
  );

  it.each(LOCALES)(
    "%s skills.policy.hints.reviewed tells members they can import drafts",
    (locale) => {
      const hint = policyCopy(locale, "hints.reviewed");

      expect(hint).toBeTypeOf("string");
      expect(hint as string).toMatch(IMPORT_WORD);
      expect(hint as string).toMatch(DRAFT_WORD);
    },
  );

  it("does not leak the internal policy identifiers into any locale's copy", () => {
    for (const locale of LOCALES) {
      for (const key of POLICY_KEYS) {
        const value = policyCopy(locale, key);
        expect(value).toBeTypeOf("string");
        expect(value as string).not.toMatch(/trusted_team|skills_policy/);
      }
    }
  });
});
