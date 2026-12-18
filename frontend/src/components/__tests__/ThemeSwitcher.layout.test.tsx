// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";

// The theme control is the same kind of control as its neighbours in the bars
// ("Sesiones", "Docs", the language switcher): 13px at weight 500 in a 34px
// row, not a 30px bold button that sits higher than them.
describe("ThemeSwitcher in the bar", () => {
  it("matches the bar's other controls", () => {
    renderWithProviders(<ThemeSwitcher />);
    const trigger = screen.getByRole("button");

    expect(trigger).toHaveClass("h-[34px]", "text-small", "font-medium", "pointer-coarse:h-[44px]");
    expect(trigger.className).not.toMatch(/font-bold|text-\[12\.5px\]|h-\[var\(--control-height-sm\)\]/);
  });

  // F19, 2.5.3: the name contains the value it shows, so "Tema: Oscuro", and a
  // speech-input user who says the visible word reaches it.
  it("is named by the word Theme followed by the value it shows", () => {
    localStorage.setItem("valaris-theme", "dark");
    renderWithProviders(<ThemeSwitcher />);
    const trigger = screen.getByRole("button");

    expect(trigger).toHaveAccessibleName("Theme: Dark");
    expect(trigger.querySelector(".sr-only")).toHaveTextContent("Theme:");
    localStorage.clear();
  });
});
