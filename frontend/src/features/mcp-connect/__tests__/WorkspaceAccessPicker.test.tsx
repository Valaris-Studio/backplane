// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { describe, expect, it } from "vitest";
import { renderWithProviders, screen, userEvent, within } from "@/test/test-utils";
import { WorkspaceAccessPicker } from "../components/WorkspaceAccessPicker";
import type { AccessibleWorkspace, WorkspaceAccessSelection } from "../workspace-access";

const DEFAULT: AccessibleWorkspace = {
  id: "ws-default",
  name: "Default",
  canWrite: true,
  boards: [
    { id: "board-test", name: "Test Board" },
    { id: "board-roadmap", name: "Roadmap" },
  ],
};
const OPERATIONS: AccessibleWorkspace = {
  id: "ws-ops",
  name: "Operations",
  canWrite: false,
  boards: [{ id: "board-incidents", name: "Incidents" }],
};
const EMPTY: AccessibleWorkspace = { id: "ws-empty", name: "Empty", canWrite: true, boards: [] };

function renderPicker({
  workspaces = [DEFAULT, OPERATIONS],
  initial = new Map(),
  disabled = false,
}: {
  workspaces?: AccessibleWorkspace[];
  initial?: WorkspaceAccessSelection;
  disabled?: boolean;
} = {}) {
  const seen: { current: WorkspaceAccessSelection } = { current: initial };
  function Harness() {
    const [value, setValue] = useState<WorkspaceAccessSelection>(initial);
    return (
      <WorkspaceAccessPicker
        workspaces={workspaces}
        value={value}
        disabled={disabled}
        onChange={(next) => {
          seen.current = next;
          setValue(next);
        }}
      />
    );
  }
  renderWithProviders(<Harness />);
  return seen;
}

const workspaceBox = (name: string) => screen.getByRole("checkbox", { name });
const workspaceGroup = (name: string) => screen.getByRole("group", { name: new RegExp(`^${name}`) });

describe("WorkspaceAccessPicker", () => {
  it("offers every workspace as its own group, saying where the person can only read", () => {
    renderPicker();

    expect(workspaceGroup("Default")).toBeInTheDocument();
    expect(workspaceGroup("Operations")).toHaveAccessibleName(/read only here/i);
    expect(workspaceBox("Operations")).toHaveAccessibleDescription(/read only here/i);
    expect(workspaceBox("Default")).not.toHaveAccessibleDescription(/read only here/i);
    expect(workspaceBox("Default")).not.toBeChecked();
    expect(screen.queryByRole("checkbox", { name: "Test Board" })).not.toBeInTheDocument();
  });

  it("lets the person tick several workspaces, each with its own boards", async () => {
    const user = userEvent.setup();
    const seen = renderPicker();

    await user.click(workspaceBox("Default"));
    await user.click(workspaceBox("Operations"));
    await user.click(screen.getByRole("checkbox", { name: "Roadmap" }));
    await user.click(screen.getByRole("checkbox", { name: "Incidents" }));

    expect(seen.current).toEqual(
      new Map([
        ["ws-default", { allBoards: false, boardIds: new Set(["board-roadmap"]) }],
        ["ws-ops", { allBoards: false, boardIds: new Set(["board-incidents"]) }],
      ]),
    );
    expect(within(workspaceGroup("Default")).getByRole("checkbox", { name: "Test Board" })).not.toBeChecked();
  });

  it("reveals a workspace's choices only while it is ticked, and points the checkbox at them", async () => {
    const user = userEvent.setup();
    const seen = renderPicker();

    await user.click(workspaceBox("Default"));
    const controlled = workspaceBox("Default").getAttribute("aria-controls");
    expect(controlled).toBeTruthy();
    const choices = document.getElementById(controlled!);
    expect(choices).toContainElement(screen.getByRole("checkbox", { name: /all boards in default, including future ones/i }));
    expect(choices).toContainElement(screen.getByRole("checkbox", { name: "Roadmap" }));

    await user.click(screen.getByRole("checkbox", { name: "Roadmap" }));
    await user.click(workspaceBox("Default"));
    expect(screen.queryByRole("checkbox", { name: "Roadmap" })).not.toBeInTheDocument();
    expect(seen.current.size).toBe(0);
    expect(workspaceBox("Default")).toHaveFocus();
  });

  it("puts All boards first, then replaces the list with one sentence and a warning", async () => {
    const user = userEvent.setup();
    const seen = renderPicker();

    await user.click(workspaceBox("Default"));
    const group = within(workspaceGroup("Default"));
    const [allBoards, firstBoard] = group.getAllByRole("checkbox").slice(1);
    expect(allBoards).toHaveAccessibleName(/all boards in default, including future ones/i);
    expect(firstBoard).toHaveAccessibleName("Test Board");

    await user.click(allBoards!);
    expect(allBoards).toHaveFocus();
    expect(group.queryByRole("checkbox", { name: "Test Board" })).not.toBeInTheDocument();
    expect(group.getByText(/reaches every board in default/i)).toBeInTheDocument();
    expect(group.getByRole("note")).toHaveTextContent(/boards created here later, without asking you again/i);
    expect(seen.current.get("ws-default")).toEqual({ allBoards: true, boardIds: new Set() });
  });

  it("restores the list with every current board ticked when All boards is unticked", async () => {
    const user = userEvent.setup();
    const seen = renderPicker();

    await user.click(workspaceBox("Default"));
    const allBoards = screen.getByRole("checkbox", { name: /all boards in default/i });
    await user.click(allBoards);
    await user.click(allBoards);

    expect(screen.getByRole("checkbox", { name: "Test Board" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Roadmap" })).toBeChecked();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(seen.current.get("ws-default")).toEqual({
      allBoards: false,
      boardIds: new Set(["board-test", "board-roadmap"]),
    });
  });

  it("still offers All boards in a workspace without boards", async () => {
    const user = userEvent.setup();
    renderPicker({ workspaces: [EMPTY] });

    await user.click(workspaceBox("Empty"));
    expect(screen.getByText(/this workspace has no boards yet/i)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /all boards in empty/i })).toBeEnabled();
  });

  it("works from the keyboard alone, in reading order, without moving focus", async () => {
    const user = userEvent.setup();
    renderPicker();

    await user.tab();
    expect(workspaceBox("Default")).toHaveFocus();
    await user.keyboard(" ");
    expect(workspaceBox("Default")).toBeChecked();
    expect(workspaceBox("Default")).toHaveFocus();

    await user.tab();
    expect(screen.getByRole("checkbox", { name: /all boards in default/i })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("checkbox", { name: "Test Board" })).toHaveFocus();
    await user.keyboard(" ");
    expect(screen.getByRole("checkbox", { name: "Test Board" })).toBeChecked();
    await user.tab();
    await user.tab();
    expect(workspaceBox("Operations")).toHaveFocus();
  });

  it("shows a ticked selection as it was given and freezes it while disabled", () => {
    renderPicker({
      disabled: true,
      initial: new Map([
        ["ws-default", { allBoards: false, boardIds: new Set(["board-roadmap"]) }],
        ["ws-ops", { allBoards: true, boardIds: new Set<string>() }],
      ]),
    });

    expect(workspaceBox("Default")).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Roadmap" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /all boards in operations/i })).toBeChecked();
    for (const checkbox of screen.getAllByRole("checkbox")) expect(checkbox).toBeDisabled();
  });

  it("can use a warning that fits where it is shown", async () => {
    const user = userEvent.setup();
    function Harness() {
      const [value, setValue] = useState<WorkspaceAccessSelection>(
        new Map([["ws-default", { allBoards: false, boardIds: new Set<string>() }]]),
      );
      return (
        <WorkspaceAccessPicker
          workspaces={[DEFAULT]}
          value={value}
          onChange={setValue}
          allBoardsWarning="Custom warning"
        />
      );
    }
    renderWithProviders(<Harness />);

    await user.click(screen.getByRole("checkbox", { name: /all boards in default/i }));
    expect(screen.getByRole("note")).toHaveTextContent("Custom warning");
  });
});
