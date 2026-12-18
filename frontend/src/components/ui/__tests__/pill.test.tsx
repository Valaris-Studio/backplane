// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Pill } from "../pill";

describe("Pill", () => {
  it("renders its children", () => {
    render(<Pill>owner</Pill>);
    expect(screen.getByText("owner")).toBeInTheDocument();
  });

  // A tag is a quiet word inside a fine boundary: no pill, no uppercase
  // eyebrow, no fill, and on the 12px type floor.
  it("applies the shared tag shape classes", () => {
    render(<Pill>tag</Pill>);
    const pill = screen.getByText("tag");
    expect(pill).toHaveClass(
      "inline-flex",
      "shrink-0",
      "items-center",
      "border",
      "border-border",
      "text-fine",
    );
    expect(pill.className).not.toMatch(/rounded-full|uppercase|\bbg-/);
  });

  it("merges a custom className for tint", () => {
    render(<Pill className="bg-info/16 text-info">info</Pill>);
    const pill = screen.getByText("info");
    expect(pill).toHaveClass("bg-info/16", "text-info");
  });

  it("supports a tint variant", () => {
    render(<Pill tint="muted">muted</Pill>);
    expect(screen.getByText("muted")).toHaveClass("text-muted-foreground");
    expect(screen.getByText("muted")).not.toHaveClass("bg-muted");
  });

  it("colours a state tint as the state's ink, never as a fill", () => {
    render(<Pill tint="warning">pending</Pill>);
    expect(screen.getByText("pending")).toHaveClass("text-waiting", "font-semibold");
    expect(screen.getByText("pending").className).not.toMatch(/\bbg-/);
  });
});
