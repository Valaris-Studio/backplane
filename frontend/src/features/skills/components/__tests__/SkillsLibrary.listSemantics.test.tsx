// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, afterEach } from "vitest";
import { act, screen, within, userEvent } from "@/test/test-utils";

// The library is a list of buttons, not a listbox: each section is a group
// named by its heading and holds a plain list; each row's main target is a
// button, and the row whose detail is open is marked aria-current. A listbox
// may only hold options, and these rows carry headings and buttons of their
// own (review F13). The search box still drives the rows from the keyboard.
vi.mock("@/hooks/useWorkspaceAdmin", () => ({
  useWorkspaceAdmin: () => ({
    role: "admin",
    isAdmin: true,
    isLoading: false,
    isError: false,
  }),
}));

import {
  activeOption,
  findRow,
  findSection,
  renderLibrary,
  searchBox,
  stubLibrary,
} from "./skills-library-harness";

afterEach(() => {
  vi.useRealTimers();
});

describe("SkillsLibrary list semantics", () => {
  it("uses no listbox and no options", async () => {
    stubLibrary();
    renderLibrary();
    await findSection("workspace");

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("puts each section's rows in a list whose items lead with a row button", async () => {
    stubLibrary();
    renderLibrary();

    const workspace = await findSection("workspace", 2);
    const list = within(workspace).getByRole("list");
    const items = within(list).getAllByRole("listitem");

    expect(items).toHaveLength(2);
    expect(within(items[0]!).getAllByRole("button")[0]).toHaveAccessibleName(
      "Release Checklist",
    );
  });

  it("names a row by its title and describes it with the rest of its text", async () => {
    stubLibrary();
    renderLibrary();

    const row = await findRow("workspace", "Release Checklist");

    expect(row).toHaveAccessibleName("Release Checklist");
    expect(row).toHaveAccessibleDescription(
      /Steps for tagging and shipping a release/,
    );
  });

  it("marks the open row aria-current and no other", async () => {
    stubLibrary();
    renderLibrary({ search: "?skill=incident-triage" });

    const open = await findRow("workspace", "Incident Triage");
    const other = await findRow("workspace", "Release Checklist");

    expect(open).toHaveAttribute("aria-current", "true");
    expect(other).not.toHaveAttribute("aria-current");
  });

  it("moves aria-current to the row a click opens", async () => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    const row = await findRow("workspace", "Release Checklist");
    await user.click(row);

    expect(row).toHaveAttribute("aria-current", "true");
  });

  it("lets the search box name the active row among the buttons it controls", async () => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary();
    await findSection("workspace");

    await user.click(searchBox());
    await user.keyboard("{ArrowDown}");

    const results = document.getElementById(
      searchBox().getAttribute("aria-controls") ?? "",
    );
    expect(results).not.toBeNull();
    expect(results).toContainElement(activeOption());
    expect(activeOption()).toHaveRole("button");
  });
});

describe("SkillsLibrary search: result count", () => {
  function resultStatus() {
    return screen.getByTestId("skills-result-count");
  }

  it("says how many entries match once typing pauses, and clears it at each change", async () => {
    stubLibrary();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderLibrary();
    await findSection("workspace");
    vi.useFakeTimers({ shouldAdvanceTime: true });

    expect(resultStatus()).toHaveAttribute("role", "status");
    expect(resultStatus()).toHaveTextContent("");

    await user.type(searchBox(), "incident");
    expect(resultStatus()).toHaveTextContent("");

    await act(async () => {
      vi.advanceTimersByTime(1400);
    });
    expect(resultStatus()).toHaveTextContent(/^1 result$/);

    await user.type(searchBox(), "x");
    expect(resultStatus()).toHaveTextContent("");
    await act(async () => {
      vi.advanceTimersByTime(1400);
    });
    expect(resultStatus()).toHaveTextContent(/^0 results$/);
  });
});
