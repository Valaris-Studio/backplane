// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import { renderWithProviders, screen, within } from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";
import { TeamPanel } from "../TeamPanel";
import type { TeamRead } from "../../api/teams";

const SLUG = "test-workspace";

const SQUAD: TeamRead = {
  id: "team-1",
  slug: "squad-one",
  name: "Squad One",
  description: "Ships the frontend",
  workspace_id: "ws-1",
  board_id: null,
  created_by_id: "u-1",
  is_active: true,
  members: [
    {
      agent_id: "agent-1",
      agent_name: "coder-bot",
      agent_type: "claude_code",
      roles: ["implementer", "triage"],
      role_warnings: [],
      added_at: "2026-04-01T00:00:00Z",
    },
  ],
  created_at: "2026-04-01T00:00:00Z",
  updated_at: "2026-04-01T00:00:00Z",
};

const EMPTY_TEAM: TeamRead = { ...SQUAD, id: "team-2", slug: "two", name: "Squad Two", description: "", members: [] };

function serveTeams(teams: TeamRead[] | null) {
  server.use(
    http.get(`/api/workspaces/${SLUG}/teams`, () =>
      teams ? HttpResponse.json(teams) : HttpResponse.json({ detail: "boom" }, { status: 500 }),
    ),
  );
}

describe("TeamPanel rows", () => {
  it("lists teams as rows whose name is a real link to the team's page", async () => {
    serveTeams([SQUAD, EMPTY_TEAM]);
    renderWithProviders(<TeamPanel slug={SLUG} />);

    const link = await screen.findByRole("link", { name: "Squad One" });
    expect(link).toHaveAttribute("href", `/${SLUG}/teams/team-1`);
    const list = screen.getByRole("list", { name: "Teams" });
    expect(within(list).getAllByRole("listitem", { name: /squad/i })).toHaveLength(2);
  });

  it("counts members in words, with the right plural", async () => {
    serveTeams([SQUAD, EMPTY_TEAM]);
    renderWithProviders(<TeamPanel slug={SLUG} />);

    const squad = await screen.findByRole("listitem", { name: "Squad One" });
    expect(squad).toHaveTextContent("1 member");
    expect(squad).not.toHaveTextContent("1 members");
    expect(screen.getByRole("listitem", { name: "Squad Two" })).toHaveTextContent("0 members");
  });

  it("names each member's roles in words and names every action after its target", async () => {
    serveTeams([SQUAD]);
    renderWithProviders(<TeamPanel slug={SLUG} />);

    const squad = await screen.findByRole("listitem", { name: "Squad One" });
    // A known role reads in words; a custom one is shown as configured.
    expect(squad).toHaveTextContent("Implementer");
    expect(squad).toHaveTextContent("triage");

    expect(within(squad).getByRole("button", { name: "Add team member to Squad One" })).toBeInTheDocument();
    expect(within(squad).getByRole("button", { name: "Deactivate team Squad One" })).toBeInTheDocument();
    expect(within(squad).getByRole("button", { name: "Remove team member coder-bot" })).toBeInTheDocument();
  });

  it("carries its title, team count and Create team in one heading row when titled", async () => {
    serveTeams([SQUAD, EMPTY_TEAM]);
    renderWithProviders(<TeamPanel slug={SLUG} title="Teams" />);

    await screen.findByRole("link", { name: "Squad One" });
    const heading = screen.getByRole("heading", { name: "Teams" });
    const row = heading.parentElement!;
    expect(row).toHaveTextContent("2");
    expect(within(row).getByRole("button", { name: "Create team" })).toBeInTheDocument();
  });

  it("says there are no teams with a heading, one sentence and the one Create team action", async () => {
    serveTeams([]);
    renderWithProviders(<TeamPanel slug={SLUG} title="Teams" />);

    const empty = await screen.findByRole("heading", { name: "No teams created yet" });
    const state = empty.closest("section")!;
    expect(within(state).getByText(/roles they may take/i)).toBeInTheDocument();
    expect(within(state).getByRole("button", { name: "Create team" })).toBeInTheDocument();
    // No second Create team floating above the empty state.
    expect(screen.getAllByRole("button", { name: "Create team" })).toHaveLength(1);
  });

  it("keeps Create team quiet where its host already has the screen's primary action", async () => {
    serveTeams([SQUAD]);
    renderWithProviders(<TeamPanel slug={SLUG} />);

    await screen.findByRole("link", { name: "Squad One" });
    expect(screen.getByRole("button", { name: "Create team" })).not.toHaveClass("bg-primary");
  });

  it("names a failed load as an alert", async () => {
    serveTeams(null);
    renderWithProviders(<TeamPanel slug={SLUG} />);

    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });
});
