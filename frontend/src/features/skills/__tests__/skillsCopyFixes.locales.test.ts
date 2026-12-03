// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";
import ptBr from "@/i18n/locales/pt-BR.json";

// Copy rewritten by the skills design pass (spec 7.2 bindings, 7.3 board
// empties, 7.6, 7.7) that renders outside the library page: board settings,
// the authoring dialog, the proposal strip and the lint strip. A missed
// translation ships silently (i18next falls back to English), and a stale one
// keeps stating what the design pass found wrong ("Playbook", "loop grant",
// "pending review" with no word on who decides).
const EXPECTED_ENGLISH = {
  "boardSection.hint": "Skills that agents receive when they work on this board.",
  "boardSection.help":
    "A runner copies these skills into the working tree before each run. People using their own agents can ask it to install the same set.",
  "boardSection.stateBoundHelp": "Agents on this board receive this skill.",
  "boardSection.stateBoundDisabled": "Bound, turned off",
  "boardSection.stateBoundDisabledHelp":
    "Kept on the board but not sent to agents.",
  "boardSection.pinHelp":
    '"Latest published" follows new versions as they are published. A pinned version does not change until you change it here.',
  "boardSection.uncoveredBanner":
    "This board's loop does not allow tools this skill expects: {{toolsets}}",
  "boardSection.uncoveredHint":
    "Allow them in the board's loop settings, or agents will not be able to follow parts of the skill.",
  "boardSection.readOnly":
    "Only people who can manage skills can change these.",
  "boardSection.empty": "This workspace has no skills yet.",
  "boardSection.openSkills": "Open skills",
  "boardSection.noneBound":
    "No skills bound. Agents on this board work without workspace skills.",
  // Not worded by the spec: a binding that follows the latest published
  // version of a skill that has only a draft resolves to nothing.
  "boardSection.draftOnly":
    "This skill has no published version yet, so agents on this board are not receiving it. A draft never reaches a run.",
  "detail.lintWarnings": "This skill names tools outside its toolsets: {{tools}}",
  "proposal.pendingBanner":
    "An agent proposed version {{version}} of this skill. It is not published until someone approves it.",
  "proposal.pendingBannerNoRights":
    "An agent proposed version {{version}} of this skill. Someone who can manage skills has to review it.",
  "authoring.createSkillDescription":
    "Write the skill as a SKILL.md file. Its name and description come from the block at the top of the file. You can add text files beside it. Binary files can only arrive through import or an agent.",
  "authoring.createVersion": "Save draft",
  "authoring.pathHint":
    "Path inside the skill. Mention it in SKILL.md so agents know to read it.",
} as const;

type CopyKey = keyof typeof EXPECTED_ENGLISH;
const COPY_KEYS = Object.keys(EXPECTED_ENGLISH) as CopyKey[];

// What these keys said in es and pt-BR before the rewrite. Still holding one
// of them means the locale was never retranslated from the new English.
const STALE_TRANSLATIONS: Record<string, Partial<Record<CopyKey, string>>> = {
  es: {
    "boardSection.hint":
      "Elige qué habilidades del espacio de trabajo reciben los agentes en este tablero.",
    "boardSection.stateBoundDisabled": "Vinculada · deshabilitada",
    "boardSection.uncoveredBanner":
      "La concesión de herramientas del bucle de este tablero no cubre: {{toolsets}}",
    "boardSection.uncoveredHint":
      "Amplía tools en la configuración del bucle del tablero para cubrirlos.",
    "detail.lintWarnings":
      "El playbook menciona herramientas fuera de sus toolsets: {{tools}}",
    "proposal.pendingBanner":
      "Un agente propuso la versión {{version}} de esta habilidad; está pendiente de revisión.",
    "authoring.createSkillDescription":
      "Redacta la habilidad como un paquete SKILL.md; su frontmatter aporta el nombre y la descripción. Reúne un método reutilizable que otro agente pueda seguir en otra tarjeta. Este editor crea archivos de texto; no puede agregar un archivo binario.",
    "authoring.createVersion": "Crear versión",
    "authoring.pathHint":
      "Ruta relativa dentro del paquete de la habilidad — referénciala desde SKILL.md.",
  },
  "pt-BR": {
    "boardSection.hint":
      "Escolha quais habilidades do espaço de trabalho os agentes recebem neste quadro.",
    "boardSection.stateBoundDisabled": "Vinculada · desabilitada",
    "boardSection.uncoveredBanner":
      "A concessão de ferramentas do loop deste quadro não cobre: {{toolsets}}",
    "boardSection.uncoveredHint":
      "Amplie tools na configuração do loop do quadro para cobri-los.",
    "detail.lintWarnings":
      "O playbook menciona ferramentas fora dos seus toolsets: {{tools}}",
    "proposal.pendingBanner":
      "Um agente propôs a versão {{version}} desta habilidade; está pendente de revisão.",
    "authoring.createSkillDescription":
      "Escreva a habilidade como um pacote SKILL.md; o frontmatter fornece o nome e a descrição. Reúna um método reutilizável que outro agente possa seguir em outro cartão. Este editor cria arquivos de texto; não consegue adicionar um arquivo binário.",
    "authoring.createVersion": "Criar versão",
    "authoring.pathHint":
      "Caminho relativo dentro do pacote da habilidade — referencie-o a partir do SKILL.md.",
  },
};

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

describe("skills copy fixed by the design pass", () => {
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
      expect(skillsCopy(locale, key)).not.toBe(EXPECTED_ENGLISH[key]);
    },
  );

  it.each(
    Object.entries(STALE_TRANSLATIONS).flatMap(([locale, staleByKey]) =>
      Object.entries(staleByKey).map(([key, stale]) => ({ locale, key, stale })),
    ),
  )(
    "$locale skills.$key is retranslated from the new English, not the old copy",
    ({ locale, key, stale }) => {
      expect(skillsCopy(locale, key)).not.toBe(stale);
    },
  );

  it.each(everyTranslatedLocaleAndKey)(
    "$locale skills.$key keeps the English placeholders",
    ({ locale, key }) => {
      const value = skillsCopy(locale, key);

      expect(value).toBeTypeOf("string");
      expect(placeholders(value as string)).toEqual(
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

  it.each(LOCALES)(
    "%s skills.detail.lintWarnings no longer calls a skill a playbook",
    (locale) => {
      const value = skillsCopy(locale, "detail.lintWarnings");

      expect(value).toBeTypeOf("string");
      expect(value as string).not.toMatch(/playbook/i);
    },
  );
});
