// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { renderWithProviders, screen, within } from "@/test/test-utils";
import type { OwnerSession } from "@/types/owner-session";
import { OwnerSessionCompactRow, repositoryLabel } from "../OwnerSessionCompactRow";

describe("repositoryLabel", () => {
  it.each([
    ["github.com/valaris-studio/backplane", "valaris-studio/backplane"],
    ["https://github.com/valaris-studio/backplane.git", "valaris-studio/backplane"],
    ["git@github.com:valaris-studio/backplane.git", "valaris-studio/backplane"],
    ["ssh://git@git.example.test:2222/platform/runner", "platform/runner"],
    ["gitlab.com/group/subgroup/project/", "subgroup/project"],
    ["acme/widgets", "acme/widgets"],
    ["backplane", "backplane"],
  ])("names %j by its owner and name: %j", (repository, label) => {
    expect(repositoryLabel(repository)).toBe(label);
  });
});

function session(overrides: Partial<OwnerSession> = {}): OwnerSession {
  return {
    id: "s1", workspace_id: "ws-acme", workspace_slug: "acme", workspace_name: "Acme Platform",
    board_id: "board-1", board_name: "Delivery", parent_session_id: null,
    harness: "codex_cli", harness_display_name: "Codex", title: "Prepare the frontend review",
    repository: "https://github.com/valaris-studio/backplane.git", branch: "feat/catalog-export-table",
    status: "active", display_state: "active", started_at: "2026-12-11T10:00:00Z",
    last_event_at: "2026-12-11T11:00:00Z", ended_at: null, ended_reason: null, idle_since: null,
    event_count: 10, activity_event_count: 8, coverage: "activity", capture_gaps: 0, capture_levels: ["standard"],
    child_count: 5, link_count: 0, link_preview: [],
    ...overrides,
  } as OwnerSession;
}

function renderRow(overrides: Partial<OwnerSession> = {}) {
  return renderWithProviders(<ul><OwnerSessionCompactRow session={session(overrides)} /></ul>);
}

describe("OwnerSessionCompactRow facts", () => {
  it("shows the repository by owner and name, cut from the start, and keeps the full address as the link's name", () => {
    renderRow();
    const link = screen.getByRole("link", { name: "https://github.com/valaris-studio/backplane.git" });
    const label = within(link).getByText("valaris-studio/backplane");
    // jsdom has no layout: an rtl box puts the ellipsis on the left, so the name's end stays visible.
    expect(label.className).toMatch(/\[direction:rtl\]/);
    expect(link.getAttribute("title")).toMatch(/https:\/\/github\.com\/valaris-studio\/backplane\.git/);
  });

  it("gives the branch room for about 24 characters before it cuts", () => {
    renderRow();
    const branch = within(screen.getByRole("link", { name: "feat/catalog-export-table" })).getByText("feat/catalog-export-table");
    expect(branch.className).toMatch(/max-w-\[24ch\]/);
  });

  it("gives a finger room: the title's hit area reaches 44px without moving the text, the facts' links 24px (ruling 29.6)", () => {
    renderRow({ link_count: 1, link_preview: [{ entity_type: "note", entity_id: "n1", workspace_id: "ws-acme", workspace_slug: "acme", workspace_name: "Acme Platform", board_id: null, board_name: null, title: "Handoff", relation: "changed", provenance: "exact" }] } as Partial<OwnerSession>);
    // jsdom has no pointer media: the coarse-pointer classes are the contract.
    const title = screen.getByRole("link", { name: "Prepare the frontend review" });
    expect(title.className).toMatch(/pointer-coarse:after:-inset-y-\[13px\]/);
    for (const name of ["Acme Platform", "Delivery", "https://github.com/valaris-studio/backplane.git", "feat/catalog-export-table"]) {
      expect(screen.getByRole("link", { name }).className).toContain("pointer-coarse:py-[3px]");
    }
    expect(screen.getByRole("button", { name: "1 linked item" }).className).toContain("pointer-coarse:py-[3px]");
  });

  it("draws each separator as its fact's own leading mark, clipped at the start of every line", () => {
    const { container } = renderRow();
    // No separator is a text node, so none can end a line or be read aloud.
    expect(container.textContent).not.toContain("·");
    const lines = container.querySelectorAll("[data-fact-line]");
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      // jsdom has no layout: the clip and the one-mark shift are the contract.
      expect(line.className).toMatch(/(^|\s)overflow-hidden(\s|$)/);
      const flow = line.firstElementChild!;
      expect(flow.className).toMatch(/-ml-\[1em\]/);
      for (const fact of flow.children) expect(fact.className).toMatch(/before:\[content:'·'_\/_''\]/);
    }
  });
});
