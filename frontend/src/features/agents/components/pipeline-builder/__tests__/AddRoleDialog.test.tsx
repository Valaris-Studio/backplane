// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { renderWithProviders, screen } from "@/test/test-utils";
import { AddRoleDialog } from "../AddRoleDialog";

describe("AddRoleDialog", () => {
  it("exposes which starter template is chosen, not only by colour", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <AddRoleDialog open existingRoles={[]} onOpenChange={vi.fn()} onSubmit={vi.fn()} />,
    );

    expect(screen.getByTestId("lifecycle-template-blank")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("lifecycle-template-copy_reviewer")).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    await user.click(screen.getByTestId("lifecycle-template-copy_reviewer"));

    expect(screen.getByTestId("lifecycle-template-copy_reviewer")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByTestId("lifecycle-template-blank")).toHaveAttribute("aria-pressed", "false");
  });

  it("submits the typed name with the chosen template", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    renderWithProviders(
      <AddRoleDialog open existingRoles={[]} onOpenChange={vi.fn()} onSubmit={onSubmit} />,
    );

    await user.type(screen.getByTestId("lifecycle-add-role-name"), "docs");
    await user.click(screen.getByTestId("lifecycle-template-copy_documentator"));
    await user.click(screen.getByTestId("lifecycle-add-role-submit"));

    expect(onSubmit).toHaveBeenCalledWith("docs", "copy_documentator");
  });
});
