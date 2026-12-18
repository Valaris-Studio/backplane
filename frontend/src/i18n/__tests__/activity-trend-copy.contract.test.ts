// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createInstance } from "i18next";
import { describe, expect, it } from "vitest";
import en from "../locales/en.json";
import es from "../locales/es.json";
import ptBr from "../locales/pt-BR.json";

type Catalog = Record<string, unknown>;

const catalogs: Record<string, Catalog> = { en, es, "pt-BR": ptBr };

function read(catalog: Catalog, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (node, key) =>
        node !== null && typeof node === "object"
          ? (node as Catalog)[key]
          : undefined,
      catalog,
    );
}

const TREND = "dashboard.activityTrend";

// The approved English copy, key by key. A reworded or missing string fails
// here before it can reach a screenshot.
const ENGLISH: Record<string, string> = {
  [`${TREND}.title`]: "Activity trend",
  [`${TREND}.rangeLabel`]: "Trend range",
  [`${TREND}.days_one`]: "{{count}} day",
  [`${TREND}.days_other`]: "{{count}} days",
  [`${TREND}.today`]: "Today",
  [`${TREND}.events_one`]: "event",
  [`${TREND}.events_other`]: "events",
  [`${TREND}.changeUp`]: "↑ {{percent}}% vs previous {{count}} days",
  [`${TREND}.changeDown`]: "↓ {{percent}}% vs previous {{count}} days",
  [`${TREND}.changeFlat`]: "Same as the previous {{count}} days",
  [`${TREND}.changeLarge`]: "↑ 10x or more vs previous {{count}} days",
  [`${TREND}.changeNoPrevious`]: "No activity in the previous {{count}} days",
  [`${TREND}.busiestDay`]: "Busiest day",
  [`${TREND}.busiestWeek`]: "Busiest week",
  [`${TREND}.weekOf`]: "Week of {{date}}",
  [`${TREND}.quietDays`]: "Quiet days",
  [`${TREND}.quietWeeks`]: "Quiet weeks",
  [`${TREND}.peopleAndAgents`]: "People and agents",
  [`${TREND}.peopleAgentsSplit`]: "{{people}}% people · {{agents}}% agents",
  [`${TREND}.colorBy`]: "Color by",
  [`${TREND}.colorByType`]: "Type",
  [`${TREND}.colorByPerson`]: "Person",
  [`${TREND}.filterPeople`]: "People and agents",
  [`${TREND}.filterPeopleAll`]: "Everyone",
  [`${TREND}.filterPeopleSome_one`]: "{{count}} selected",
  [`${TREND}.filterPeopleSome_other`]: "{{count}} selected",
  [`${TREND}.filterTypes`]: "Types",
  [`${TREND}.filterTypesAll`]: "All types",
  [`${TREND}.filterBoard`]: "Board",
  [`${TREND}.filterBoardAll`]: "All boards",
  [`${TREND}.reset`]: "Reset",
  [`${TREND}.resetFilters`]: "Reset filters",
  [`${TREND}.family.cards`]: "Cards",
  [`${TREND}.family.moves`]: "Card moves",
  [`${TREND}.family.notes`]: "Notes and docs",
  [`${TREND}.family.runs`]: "Agent runs",
  // Boards, columns, repos, templates, skills, workspace settings, channels
  // and agents: everything about how the workspace is set up.
  [`${TREND}.family.setup`]: "Setup",
  [`${TREND}.family.people`]: "People and access",
  [`${TREND}.family.other`]: "Other",
  [`${TREND}.others_one`]: "{{count}} other",
  [`${TREND}.others_other`]: "{{count}} others",
  [`${TREND}.removedAgent`]: "Removed agent",
  [`${TREND}.agentBadge`]: "Agent",
  [`${TREND}.thisWeek`]: "This week",
  [`${TREND}.dateRange`]: "{{start}} to {{end}}",
  [`${TREND}.viewInHistory`]: "View in history",
  [`${TREND}.legendLabel`]: "Series. Select one to show only it",
  // `events` arrives counted and pluralised ("1 event", "177 events").
  [`${TREND}.plotLabel`]:
    "Activity per {{unit}}, last {{count}} days, {{events}}",
  [`${TREND}.unitDay`]: "day",
  [`${TREND}.unitWeek`]: "week",
  [`${TREND}.barSummary`]: "{{date}}: {{events}}. {{breakdown}}",
  [`${TREND}.barQuiet`]: "{{date}}: no activity",
  [`${TREND}.timezoneNote`]: "Days follow your time zone ({{timezone}}).",
  // When the zone the server used is not the browser's: it could not use theirs.
  [`${TREND}.timezoneFallbackNote`]:
    "Days follow {{timezone}} because your time zone could not be used.",
  [`${TREND}.partialNote`]: "Today is still in progress.",
  [`${TREND}.showTable`]: "Show as table",
  [`${TREND}.hideTable`]: "Hide table",
  [`${TREND}.tableCaption`]: "Activity per {{unit}} by {{dimension}}",
  [`${TREND}.tableDate`]: "Date",
  [`${TREND}.tableTotal`]: "Total",
  [`${TREND}.emptyTitle`]: "No activity in the last {{count}} days.",
  [`${TREND}.emptyHint`]: "Create a card or a note and it will show up here.",
  [`${TREND}.noMatch`]: "Nothing matches these filters.",
  [`${TREND}.error`]: "Could not load activity.",
  [`${TREND}.retry`]: "Try again",
  [`${TREND}.fullWidth`]: "Full width",
  // The trend on the global entry adds up every workspace of the viewer.
  [`${TREND}.globalScopeNote`]: "Adds up every workspace you belong to.",
  [`${TREND}.globalEmptyHint`]:
    "Activity from every workspace you belong to shows up here.",
  "activity.history.upTo": "Up to {{date}}",
  "activity.history.clearUpTo": "Show latest",
};

// Replaced by the keys above. A leftover would be dead copy that translators
// keep paying for.
const RETIRED = [
  `${TREND}.empty`,
  `${TREND}.chartLabel_one`,
  `${TREND}.chartLabel_many`,
  `${TREND}.chartLabel_other`,
  `${TREND}.pointEvents_one`,
  `${TREND}.pointEvents_many`,
  `${TREND}.pointEvents_other`,
  `${TREND}.pointAria`,
];

// Spelled the same in Spanish and Portuguese; everything else must be translated.
const SAME_IN_EVERY_LANGUAGE = new Set([`${TREND}.tableTotal`]);

const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/;
const stemOf = (key: string) => key.replace(PLURAL_SUFFIX, "");
const placeholdersOf = (value: string) =>
  [...value.matchAll(/\{\{\s*([^{}\s]+)\s*\}\}/g)].map((match) => match[1]).sort();

function leafKeysUnder(catalog: Catalog, root: string): string[] {
  const walk = (node: unknown, path: string): string[] =>
    node !== null && typeof node === "object"
      ? Object.entries(node as Catalog).flatMap(([key, child]) =>
          walk(child, `${path}.${key}`),
        )
      : [path];
  return walk(read(catalog, root), root);
}

const ENGLISH_KEYS = Object.keys(ENGLISH);
const TRANSLATED = ["es", "pt-BR"] as const;

describe("activity trend copy: English", () => {
  it.each(ENGLISH_KEYS)("%s carries the approved wording", (key) => {
    expect(read(en, key)).toBe(ENGLISH[key]);
  });

  it("has no trend key outside the approved list", () => {
    expect(leafKeysUnder(en, TREND).sort()).toEqual(
      ENGLISH_KEYS.filter((key) => key.startsWith(TREND)).sort(),
    );
  });

  it.each(RETIRED)("%s is gone from every locale", (key) => {
    for (const [locale, catalog] of Object.entries(catalogs)) {
      expect(read(catalog, key), `${locale} still has ${key}`).toBeUndefined();
    }
  });
});

describe.each(TRANSLATED)("activity trend copy: %s", (locale) => {
  const catalog = catalogs[locale]!;

  it("has a non-empty string for every English key", () => {
    const missing = ENGLISH_KEYS.filter((key) => {
      const value = read(catalog, key);
      return typeof value !== "string" || value.trim() === "";
    });

    expect(missing).toEqual([]);
  });

  it("has no trend key English lacks, plural forms aside", () => {
    const englishStems = new Set(ENGLISH_KEYS.map(stemOf));
    const extra = leafKeysUnder(catalog, TREND).filter(
      (key) => !englishStems.has(stemOf(key)),
    );

    expect(extra).toEqual([]);
  });

  it("keeps every placeholder of the English string, and adds none", () => {
    const mismatched = ENGLISH_KEYS.filter((key) => {
      const value = read(catalog, key);
      return (
        typeof value === "string" &&
        placeholdersOf(value).join() !== placeholdersOf(ENGLISH[key]!).join()
      );
    });

    expect(mismatched).toEqual([]);
  });

  it("is actually translated, not English left in place", () => {
    const untranslated = ENGLISH_KEYS.filter(
      (key) =>
        !SAME_IN_EVERY_LANGUAGE.has(key) &&
        // A string that is only placeholders and punctuation has nothing to translate.
        /\p{L}/u.test(ENGLISH[key]!.replace(/\{\{[^{}]+\}\}/g, "")) &&
        read(catalog, key) === ENGLISH[key],
    );

    expect(untranslated).toEqual([]);
  });

  it("keeps the direction arrows that carry the change without colour", () => {
    expect(read(catalog, `${TREND}.changeUp`)).toMatch(/^↑/);
    expect(read(catalog, `${TREND}.changeLarge`)).toMatch(/^↑/);
    expect(read(catalog, `${TREND}.changeDown`)).toMatch(/^↓/);
  });
});

describe("activity trend copy: punctuation", () => {
  it.each(Object.keys(catalogs))("%s uses no em dash or en dash", (locale) => {
    const catalog = catalogs[locale]!;
    const keys = [
      ...leafKeysUnder(catalog, TREND),
      "activity.history.upTo",
      "activity.history.clearUpTo",
    ];
    const dashed = keys.filter((key) => {
      const value = read(catalog, key);
      return typeof value === "string" && /[–—]/.test(value);
    });

    expect(dashed).toEqual([]);
  });
});

describe("activity trend copy: rendered through i18next", () => {
  async function translator(locale: string) {
    const instance = createInstance();
    await instance.init({
      lng: locale,
      fallbackLng: false,
      resources: { [locale]: { translation: catalogs[locale]! } },
      interpolation: { escapeValue: false },
    });
    return instance.t.bind(instance);
  }

  it("composes the English sentences the panel shows", async () => {
    const t = await translator("en");

    expect(t(`${TREND}.changeUp`, { percent: 18, count: 30 })).toBe(
      "↑ 18% vs previous 30 days",
    );
    expect(t(`${TREND}.changeNoPrevious`, { count: 7 })).toBe(
      "No activity in the previous 7 days",
    );
    expect(
      t(`${TREND}.plotLabel`, {
        unit: t(`${TREND}.unitDay`),
        count: 30,
        events: `898 ${t(`${TREND}.events`, { count: 898 })}`,
      }),
    ).toBe("Activity per day, last 30 days, 898 events");
    expect(
      t(`${TREND}.plotLabel`, {
        unit: t(`${TREND}.unitDay`),
        count: 30,
        events: `1 ${t(`${TREND}.events`, { count: 1 })}`,
      }),
    ).toBe("Activity per day, last 30 days, 1 event");
    expect(
      t(`${TREND}.barSummary`, {
        date: "Saturday, November 14",
        events: `26 ${t(`${TREND}.events`, { count: 26 })}`,
        breakdown: "Card moves 9, Notes and docs 8.",
      }),
    ).toBe("Saturday, November 14: 26 events. Card moves 9, Notes and docs 8.");
    expect(t(`${TREND}.timezoneNote`, { timezone: "America/Santiago" })).toBe(
      "Days follow your time zone (America/Santiago).",
    );
    expect(t(`${TREND}.timezoneFallbackNote`, { timezone: "UTC" })).toBe(
      "Days follow UTC because your time zone could not be used.",
    );
    expect(t(`${TREND}.family.setup`)).toBe("Setup");
    expect(t("activity.history.upTo", { date: "Nov 14" })).toBe("Up to Nov 14");
  });

  it.each([
    [
      "es",
      "Los días se cuentan en tu zona horaria (America/Santiago).",
      "Los días se cuentan en UTC porque no se pudo usar tu zona horaria.",
    ],
    [
      "pt-BR",
      "Os dias são contados no seu fuso horário (America/Sao_Paulo).",
      "Os dias são contados em UTC porque não foi possível usar o seu fuso horário.",
    ],
  ])(
    "says in natural %s how the days are counted, not a word for word 'follow'",
    async (locale, ownZone, fallback) => {
      const t = await translator(locale);
      const zone = locale === "es" ? "America/Santiago" : "America/Sao_Paulo";

      expect(t(`${TREND}.timezoneNote`, { timezone: zone })).toBe(ownZone);
      expect(t(`${TREND}.timezoneFallbackNote`, { timezone: "UTC" })).toBe(fallback);
    },
  );

  it("picks singular and plural forms in English", async () => {
    const t = await translator("en");

    expect(t(`${TREND}.events`, { count: 1 })).toBe("event");
    expect(t(`${TREND}.events`, { count: 0 })).toBe("events");
    expect(t(`${TREND}.others`, { count: 1 })).toBe("1 other");
    expect(t(`${TREND}.others`, { count: 3 })).toBe("3 others");
    expect(t(`${TREND}.filterPeopleSome`, { count: 2 })).toBe("2 selected");
    expect(t(`${TREND}.days`, { count: 90 })).toBe("90 days");
  });

  it.each(TRANSLATED)(
    "resolves every plural the panel can ask for in %s without falling back to a key",
    async (locale) => {
      const t = await translator(locale);
      const plurals = ["events", "others", "filterPeopleSome", "days"];
      // 1,000,000 selects the `many` category Spanish and Portuguese have.
      const counts = [0, 1, 2, 30, 1_000_000];

      const unresolved = plurals.flatMap((stem) =>
        counts
          .filter((count) => t(`${TREND}.${stem}`, { count }) === `${TREND}.${stem}`)
          .map((count) => `${stem} (${count})`),
      );

      expect(unresolved).toEqual([]);
    },
  );
});
