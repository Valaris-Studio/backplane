// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n/config";
import { renderWithProviders, screen } from "@/test/test-utils";
import { ActivityFiltersBar } from "../ActivityFilters";

afterEach(async () => {
  await i18n.changeLanguage("en");
});

function triggers() {
  return screen.getAllByRole("button").filter((button) => button.getAttribute("aria-haspopup") === "listbox");
}

describe("ActivityFiltersBar", () => {
  it.each(["en", "es", "pt-BR"])("sizes each filter to its value, never to a fixed width that cuts it (%s)", async (language) => {
    await i18n.changeLanguage(language);
    renderWithProviders(<ActivityFiltersBar filters={{}} onChange={vi.fn()} />);

    const [type, action] = triggers();
    expect(type).toHaveTextContent(i18n.t("activity.allTypes"));
    expect(action).toHaveTextContent(i18n.t("activity.allActions"));
    for (const trigger of [type!, action!]) {
      // jsdom does not lay out: pin the sizing rule that keeps the label whole.
      expect(trigger.className).not.toMatch(/(^|\s)w-(40|44)(\s|$)/);
      expect(trigger.className).toContain("w-auto");
      expect(trigger.className).toContain("min-w-[140px]");
      expect(trigger.className).toContain("max-w-[260px]");
    }
  });
});
