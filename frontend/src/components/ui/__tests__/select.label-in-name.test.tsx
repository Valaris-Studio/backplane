// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../select";

// F11, ruling 29.3 (WCAG 2.5.3): a select shows its current value, so its name
// contains that visible value after the field's own words. A speech-input user
// who says "Todos los estados" reaches it.

function StatusSelect({ trigger }: { trigger: Partial<React.ComponentProps<typeof SelectTrigger>> }) {
  return (
    <Select value="all" onValueChange={vi.fn()}>
      <SelectTrigger {...trigger}>
        <SelectValue>All statuses</SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All statuses</SelectItem>
      </SelectContent>
    </Select>
  );
}

describe("Select trigger name", () => {
  it("turns an aria-label into words before the visible value, still labelling the field", () => {
    renderWithProviders(<StatusSelect trigger={{ "aria-label": "Status" }} />);
    const trigger = screen.getByRole("button", { name: "Status All statuses" });

    expect(trigger).not.toHaveAttribute("aria-label");
    expect(trigger.querySelector(".sr-only")).toHaveTextContent("Status");
    expect(screen.getByLabelText("Status")).toBe(trigger);
  });

  it("names a trigger labelled by a <label> with the label and then the value", () => {
    renderWithProviders(
      <>
        <label htmlFor="status-field">Status</label>
        <StatusSelect trigger={{ id: "status-field" }} />
      </>,
    );

    expect(screen.getByRole("button", { name: "Status All statuses" })).toBeInTheDocument();
    expect(screen.getByLabelText("Status")).toHaveAttribute("id", "status-field");
  });

  it("keeps an explicit aria-labelledby and adds the value after it", () => {
    renderWithProviders(
      <>
        <span id="sort-words">Sort by</span>
        <StatusSelect trigger={{ "aria-labelledby": "sort-words" }} />
      </>,
    );

    expect(screen.getByRole("button", { name: "Sort by All statuses" })).toBeInTheDocument();
  });

  it("leaves a trigger with no label named by what it shows", () => {
    renderWithProviders(<StatusSelect trigger={{}} />);

    expect(screen.getByRole("button", { name: "All statuses" })).not.toHaveAttribute("aria-labelledby");
  });

  // A label that is the very text shown (a placeholder used as the label, or a
  // value that reads the same) is said once, not "Choose an account Choose an account".
  it("says an aria-label once when the placeholder shown reads the same", () => {
    renderWithProviders(
      <Select value="" onValueChange={vi.fn()}>
        <SelectTrigger aria-label="Choose an account">
          <SelectValue placeholder="Choose an account" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="a">Account A</SelectItem>
        </SelectContent>
      </Select>,
    );

    expect(screen.getByRole("button", { name: "Choose an account" })).toBeInTheDocument();
    expect(screen.getByLabelText("Choose an account")).toHaveAttribute("aria-haspopup", "listbox");
  });

  it("says a <label> once when the selected value reads the same", () => {
    renderWithProviders(
      <>
        <label htmlFor="status-filter">All statuses</label>
        <StatusSelect trigger={{ id: "status-filter" }} />
      </>,
    );

    expect(screen.getByRole("button", { name: "All statuses" })).toBeInTheDocument();
  });

  it("goes back to words and value once the value differs from the label", () => {
    const { rerender } = renderWithProviders(
      <Select value="" onValueChange={vi.fn()}>
        <SelectTrigger aria-label="Choose an account">
          <SelectValue placeholder="Choose an account">{undefined}</SelectValue>
        </SelectTrigger>
      </Select>,
    );
    rerender(
      <Select value="a" onValueChange={vi.fn()}>
        <SelectTrigger aria-label="Choose an account">
          <SelectValue placeholder="Choose an account">Account A</SelectValue>
        </SelectTrigger>
      </Select>,
    );

    expect(screen.getByRole("button", { name: "Choose an account Account A" })).toBeInTheDocument();
  });
});
