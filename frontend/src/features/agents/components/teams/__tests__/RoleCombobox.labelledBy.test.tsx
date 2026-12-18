// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import i18n from "@/i18n/config";
import { RoleCombobox } from "../RoleCombobox";

function noop() {}

describe("RoleCombobox naming", () => {
  it("takes its name from a visible label when the caller points at one", () => {
    renderWithProviders(
      <>
        <p id="claimed-roles-label">Roles this runner claims</p>
        <RoleCombobox
          labelledBy="claimed-roles-label"
          suggestions={["planner"]}
          selectedRoles={[]}
          onAdd={noop}
          onRemove={noop}
        />
      </>,
    );
    expect(screen.getByRole("combobox", { name: "Roles this runner claims" })).toBeInTheDocument();
  });

  it("keeps its own generic name when no label is given", () => {
    renderWithProviders(
      <RoleCombobox suggestions={["planner"]} selectedRoles={[]} onAdd={noop} onRemove={noop} />,
    );
    expect(
      screen.getByRole("combobox", { name: i18n.t("teams.addMember.roleComboboxLabel") }),
    ).toBeInTheDocument();
  });
});
