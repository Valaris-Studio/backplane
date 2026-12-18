// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it } from "vitest";
import i18n from "@/i18n/config";
import { formatList } from "../format";

describe("formatList", () => {
  afterEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("joins in the product's language, not the browser's", async () => {
    await i18n.changeLanguage("es");
    expect(formatList(["Bloqueadas", "Vencidas", "Mías"])).toBe("Bloqueadas, Vencidas y Mías");
    await i18n.changeLanguage("pt-BR");
    expect(formatList(["Bloqueados", "Atrasados"])).toBe("Bloqueados e Atrasados");
    await i18n.changeLanguage("en");
    expect(formatList(["Blocked", "Overdue", "Mine"])).toBe("Blocked, Overdue, and Mine");
  });

  it("can join as alternatives", async () => {
    await i18n.changeLanguage("en");
    expect(formatList(["Done", "Review"], "disjunction")).toBe("Done or Review");
  });

  it("is empty for no items and the item itself for one", () => {
    expect(formatList([])).toBe("");
    expect(formatList(["Blocked"])).toBe("Blocked");
  });
});
