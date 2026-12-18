// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "@/test/msw-server";
import { renderWithProviders, screen } from "@/test/test-utils";
import { SessionsFilterBar, SortSelect } from "../SessionsFilterBar";

const agents = [
  { key: "claude", harness: "claude_code", displayName: "Claude Code" },
  { key: "codex", harness: "codex_cli", displayName: "Codex" },
];
const filters = { q: "", state: null, board: null, linkedOnly: false, subagents: false, agent: "claude", sort: "recent" };

function renderBar() {
  server.use(http.get("*/api/workspaces/ws/boards", () => HttpResponse.json([{ id: "b1", name: "Launch" }])));
  return renderWithProviders(
    <SessionsFilterBar slug="ws" filters={filters as never} agents={agents} onChange={() => {}} />,
  );
}

describe("the sessions filter bar, for every way of reaching it", () => {
  it("names each agent chip by the words it shows, then what it does (2.5.3)", () => {
    renderBar();
    const chip = screen.getByRole("button", { name: "Claude Code, only this agent" });

    expect(chip).not.toHaveAttribute("aria-label");
    expect(chip).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Codex, only this agent" })).toHaveAttribute("aria-pressed", "false");
  });

  it("gives the chips, the search field and the selects a 44px target with a coarse pointer", async () => {
    renderBar();

    expect(screen.getByRole("button", { name: /^Claude Code/ })).toHaveClass("pointer-coarse:min-h-[44px]");
    expect(screen.getByRole("searchbox", { name: "Search sessions" })).toHaveClass("pointer-coarse:min-h-[44px]");
    expect(screen.getByRole("button", { name: /^State\b/ })).not.toHaveClass("h-9");
    expect(await screen.findByRole("button", { name: /^Board\b/ })).not.toHaveClass("h-9");
  });

  it("names each select by its words and then the value it shows, once (2.5.3)", async () => {
    renderBar();
    renderWithProviders(<SortSelect sort="recent" onChange={() => {}} />);

    expect(screen.getByRole("button", { name: "State Any state" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Board Any board" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sort Recent activity" })).toBeInTheDocument();
  });

  it("draws the search field's boundary in the control ink, never the fine rule alone", () => {
    renderBar();
    const field = screen.getByRole("searchbox", { name: "Search sessions" });

    expect(field).toHaveClass("border-control");
    expect(field).not.toHaveClass("border-border");
  });
});
