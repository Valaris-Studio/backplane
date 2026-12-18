// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { InfoTooltip } from "../InfoTooltip";

describe("InfoTooltip", () => {
  it("is reachable from the keyboard, named by its hint, and shows the hint on focus", async () => {
    const user = userEvent.setup();
    render(<InfoTooltip text="Pinned notes ride along with every run." />);

    await user.tab();

    const trigger = screen.getByRole("button", { name: "Pinned notes ride along with every run." });
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute("type", "button");
    expect(await screen.findByText("Pinned notes ride along with every run.", { selector: "[role='tooltip'] *, [role='tooltip']" })).toBeInTheDocument();
  });
});
