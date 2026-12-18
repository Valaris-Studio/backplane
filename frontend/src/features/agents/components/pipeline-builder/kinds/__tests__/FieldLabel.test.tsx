// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import { FieldLabel } from "../FieldLabel";

describe("FieldLabel help", () => {
  it("names its help button after the label, even when the label is markup rather than a string", () => {
    renderWithProviders(
      <>
        <FieldLabel htmlFor="prefix" tooltipKey="pipelineBranchExpression">
          <>
            Branch <code>prefix</code>
          </>
        </FieldLabel>
        <input id="prefix" />
      </>,
    );
    expect(screen.getByRole("button", { name: "Help: Branch prefix" })).toBeInTheDocument();
  });

  it("keeps the help's words out of the field's own name", () => {
    renderWithProviders(
      <>
        <FieldLabel htmlFor="prefix" tooltipKey="pipelineBranchExpression">
          Branch prefix
        </FieldLabel>
        <input id="prefix" />
      </>,
    );
    expect(screen.getByRole("textbox")).toHaveAccessibleName("Branch prefix");
  });
});
