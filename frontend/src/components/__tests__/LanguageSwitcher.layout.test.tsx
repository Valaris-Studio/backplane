// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";

// One control: the globe, the code and the chevron sit together. The select
// sizes to the chosen code instead of a fixed minimum width that left "ES"
// and its chevron reading as two separate controls.
describe("LanguageSwitcher layout", () => {
  it("sizes the select to its chosen code, with no fixed minimum width", () => {
    renderWithProviders(<LanguageSwitcher />);
    const select = screen.getByRole("combobox", { name: /language/i });

    expect(select.className).toContain("[field-sizing:content]");
    expect(select.className).not.toMatch(/min-w-\[/);
  });

  it("keeps the bar's 34px control, 44px on touch", () => {
    renderWithProviders(<LanguageSwitcher />);
    const select = screen.getByRole("combobox", { name: /language/i });

    expect(select).toHaveClass("h-[34px]", "pointer-coarse:h-[44px]");
  });
});
