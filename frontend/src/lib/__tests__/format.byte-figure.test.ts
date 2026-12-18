// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it } from "vitest";
import i18n from "@/i18n/config";
import { formatByteFigure } from "../format";

afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("formatByteFigure", () => {
  it("picks the unit and keeps one decimal above bytes", async () => {
    await i18n.changeLanguage("en");
    expect(formatByteFigure(512)).toBe("512 B");
    expect(formatByteFigure(2048)).toBe("2.0 KB");
    expect(formatByteFigure(5 * 1024 * 1024)).toBe("5.0 MB");
    expect(formatByteFigure(3 * 1024 ** 3)).toBe("3.0 GB");
  });

  it("never groups thousands: the figure is set in the data face", async () => {
    await i18n.changeLanguage("en");
    expect(formatByteFigure(1000)).toBe("1000 B");
    expect(formatByteFigure(1023.9 * 1024)).toBe("1023.9 KB");
  });

  it("follows the product's language for the decimal mark", async () => {
    await i18n.changeLanguage("es");
    expect(formatByteFigure(2048)).toBe("2,0 KB");
    await i18n.changeLanguage("pt-BR");
    expect(formatByteFigure(2048)).toBe("2,0 KB");
  });
});
