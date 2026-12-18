// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Button } from "../button";

// "Not available" is a quiet neutral (comp `.btn.apagado`: the third surface
// step and the muted ink), never a dimmed version of the action's colour,
// which reads as a weaker "go". Native `disabled` and `aria-disabled` both get
// it, and the cursor says why the click does nothing.

const FILLED = ["default", "destructive", "secondary", "outline", "surface"] as const;
const BARE = ["ghost", "link"] as const;

describe("Button — disabled", () => {
  it.each(FILLED)("turns a disabled %s button into the quiet neutral, not a translucent one", (variant) => {
    render(
      <Button variant={variant} disabled>
        Save
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Save" });

    expect(button).toBeDisabled();
    expect(button).toHaveClass(
      "disabled:bg-surface-3",
      "disabled:text-muted-foreground",
      "disabled:border-transparent",
      "disabled:cursor-not-allowed",
    );
    expect(button.className).not.toMatch(/disabled:opacity-|disabled:pointer-events-none/);
  });

  it.each(BARE)("keeps a disabled %s button bare, in the muted ink", (variant) => {
    render(
      <Button variant={variant} disabled>
        More
      </Button>,
    );
    const button = screen.getByRole("button", { name: "More" });

    expect(button).toHaveClass("disabled:text-muted-foreground", "disabled:cursor-not-allowed");
    expect(button.className).not.toMatch(/disabled:bg-|disabled:opacity-/);
  });

  it("gives aria-disabled the same neutral look", () => {
    render(<Button aria-disabled="true">Publish</Button>);
    expect(screen.getByRole("button", { name: "Publish" })).toHaveClass(
      "aria-disabled:bg-surface-3",
      "aria-disabled:text-muted-foreground",
      "aria-disabled:cursor-not-allowed",
    );
  });

  it("still refuses the click", () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Save
      </Button>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onClick).not.toHaveBeenCalled();
  });
});
