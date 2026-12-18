// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import i18n from "@/i18n/config";
import { useCollectionTimestamp } from "../use-collection-timestamp";

// A row's "updated" or "created" stamp is one sentence per locale, picked by
// the kind of value: a relative time reads "Atualizado há 3 min.", a date reads
// "Atualizado em 1 de nov." Gluing a fixed "Atualizado em" to whatever the
// relative formatter returned produced "Atualizado em há 3 min". The time
// itself comes from the shared formatWhen / formatShortDate, so every
// collection row says time the way the rest of the product does.

const NOW = new Date("2026-12-11T15:00:00Z");
const THREE_MINUTES_AGO = "2026-12-11T14:57:00Z";
const SIX_WEEKS_AGO = "2026-11-01T12:00:00Z";
const LAST_YEAR = "2025-03-04T12:00:00Z";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await i18n.changeLanguage("en");
});

function stamp(kind: "created" | "updated", iso: string) {
  const { result } = renderHook(() => useCollectionTimestamp());
  return result.current(kind, iso);
}

describe.each([
  ["en", "Updated 3 min. ago", "Updated Nov 1", "Created 3 min. ago", "Created Nov 1", "Updated Mar 4, 2025"],
  ["es", "Actualizado hace 3 min", "Actualizado el 1 nov", "Creado hace 3 min", "Creado el 1 nov", "Actualizado el 4 mar 2025"],
  ["pt-BR", "Atualizado há 3 min.", "Atualizado em 1 de nov.", "Criado há 3 min.", "Criado em 1 de nov.", "Atualizado em 4 de mar. de 2025"],
] as const)("in %s", (locale, updatedAgo, updatedOn, createdAgo, createdOn, updatedLastYear) => {
  beforeEach(async () => {
    await i18n.changeLanguage(locale);
  });

  it("reads a recent change as a relative time, with no preposition", () => {
    expect(stamp("updated", THREE_MINUTES_AGO)).toBe(updatedAgo);
    expect(stamp("created", THREE_MINUTES_AGO)).toBe(createdAgo);
  });

  it("reads an older change as a date, with the locale's preposition", () => {
    expect(stamp("updated", SIX_WEEKS_AGO)).toBe(updatedOn);
    expect(stamp("created", SIX_WEEKS_AGO)).toBe(createdOn);
  });

  it("adds the year only when it is not this year", () => {
    expect(stamp("updated", LAST_YEAR)).toBe(updatedLastYear);
  });
});

describe("useCollectionTimestamp edge cases", () => {
  it("returns nothing for a value that is not a date", async () => {
    await i18n.changeLanguage("en");
    expect(stamp("updated", "not a date")).toBe("");
  });

  it("treats an API timestamp without a zone as UTC, like the rest of the app", async () => {
    await i18n.changeLanguage("en");
    expect(stamp("updated", "2026-12-11T14:57:00")).toBe("Updated 3 min. ago");
  });
});
