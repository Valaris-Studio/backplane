// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import { AgentMark } from "../AgentMark";

describe("an agent's mark", () => {
  it.each([
    ["claude_code", "Claude Code", "--color-agent-claude"],
    ["codex_cli", "Codex CLI", "--color-agent-codex"],
    ["codex_desktop", "Codex app", "--color-agent-codex"],
    ["pi_cli", "Pi", "--color-agent-pi"],
    ["custom_agent", "Custom agent", "--color-agent-other"],
  ])("draws %s in its identity colour, as in the desktop app", (harness, name, token) => {
    renderWithProviders(<AgentMark harness={harness} displayName={name} />);

    expect(screen.getByRole("img", { name }).style.borderColor).toBe(`var(${token})`);
  });

  it("keeps the identity on the mark inside a filter chip; the chip itself is ink", async () => {
    const { SessionsFilterBar } = await import("../SessionsFilterBar");
    const agents = [{ key: "claude", harness: "claude_code", displayName: "Claude Code" }];
    const filters = { q: "", state: null, board: null, linkedOnly: false, subagents: false, agent: "claude" };
    renderWithProviders(
      <SessionsFilterBar slug="ws" filters={filters as never} agents={agents} onChange={() => {}} />,
    );
    const chip = screen.getByRole("button", { name: "Claude Code, only this agent" });

    expect(chip).toHaveAttribute("aria-pressed", "true");
    expect(chip).toHaveClass("border-foreground", "font-bold");
    expect(chip.style.borderColor).toBe("");
    expect(chip.querySelector("[aria-hidden='true'][style]")?.getAttribute("style")).toContain("--color-agent-claude");
    expect(chip).toHaveTextContent("Claude Code");
  });

  it("keeps the monogram in ink and takes no identity fill", () => {
    renderWithProviders(<AgentMark harness="claude_code" displayName="Claude Code" />);
    const mark = screen.getByRole("img", { name: "Claude Code" });

    expect(mark).toHaveClass("text-foreground");
    expect(mark.style.backgroundColor).toBe("");
    expect(mark.style.color).toBe("");
  });
});
