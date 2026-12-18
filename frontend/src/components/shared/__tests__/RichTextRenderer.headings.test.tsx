// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { RichTextRenderer } from "../RichTextRenderer";

// A reading outline moves focus to a heading. The renderer makes its headings focusable
// targets from the start (no tab stop), so nothing has to touch the editor-owned DOM later.
describe("RichTextRenderer headings", () => {
  it("renders headings as programmatic focus targets, never as tab stops", async () => {
    render(<RichTextRenderer content="<h1>Plan</h1><h2>Who takes what</h2><h3>Detail</h3><p>Body</p>" />);

    for (const text of ["Plan", "Who takes what", "Detail"]) {
      const heading = await screen.findByText(text);
      expect(heading).toHaveAttribute("tabindex", "-1");
      // Scrolled to, it stops clear of the sheet's close control with its focus outline whole.
      expect(heading).toHaveClass("scroll-mt-[48px]");
    }
    expect(screen.getByText("Body")).not.toHaveAttribute("tabindex");
  });
});
