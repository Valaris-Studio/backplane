// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import "@/i18n/config";
import { EditableList } from "../EditableList";
import { KeyValueList } from "../KeyValueList";

describe("editable lists name their remove controls after the item", () => {
  it("EditableList", () => {
    render(<EditableList items={["No vendor lock-in", ""]} onChange={vi.fn()} />);

    expect(screen.getByRole("button", { name: "Remove No vendor lock-in" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove this empty item" })).toBeInTheDocument();
  });

  it("KeyValueList", () => {
    render(<KeyValueList items={[{ key: "Region", value: "us-central1" }]} onChange={vi.fn()} />);

    expect(screen.getByRole("button", { name: "Remove Region" })).toBeInTheDocument();
  });
});
