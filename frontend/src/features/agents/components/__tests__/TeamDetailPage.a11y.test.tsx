// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import { Routes, Route } from "react-router-dom";
import { renderWithProviders, screen, waitFor, within } from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";
import { TeamDetailPage } from "../TeamDetailPage";
import type { TeamRead } from "../../api/teams";

const SLUG = "test-workspace";
const TEAM_ID = "team-1";

const TEAM: TeamRead = {
  id: TEAM_ID,
  slug: "squad-one",
  name: "Squad One",
  description: "",
  workspace_id: "ws-1",
  board_id: null,
  created_by_id: "u-1",
  is_active: true,
  members: [
    {
      agent_id: "agent-1",
      agent_name: "coder-bot",
      agent_type: "coding",
      roles: ["orchestrator"],
      role_warnings: [],
      added_at: "2026-04-01T00:00:00Z",
    },
  ],
  created_at: "2026-04-01T00:00:00Z",
  updated_at: "2026-04-01T00:00:00Z",
};

describe("TeamDetailPage accessibility", () => {
  it("exposes an accessible name on the remove member button", async () => {
    server.use(
      http.get(
        `/api/workspaces/${SLUG}/teams/${TEAM_ID}`,
        () => HttpResponse.json(TEAM),
      ),
      http.get(
        `/api/workspaces/${SLUG}/boards`,
        () => HttpResponse.json([]),
      ),
      http.get(`/api/workspaces/${SLUG}/config`, () =>
        HttpResponse.json({
          max_rework_attempts: 3,
          card_cooldown_hours: 1,
          commit_message_template: "",
          pr_description_template: "",
          pipeline_config: { version: 1, stages: [] },
          version: 1,
        }),
      ),
    );

    renderWithProviders(
      <Routes>
        <Route path="/:slug/teams/:teamId" element={<TeamDetailPage />} />
      </Routes>,
      { routerProps: { initialEntries: [`/${SLUG}/teams/${TEAM_ID}`] } },
    );

    await waitFor(() => {
      expect(screen.getByText("coder-bot")).toBeInTheDocument();
    });

    expect(
      screen.getByRole("button", { name: /remove team member/i }),
    ).toBeInTheDocument();
  });

  it("states the member count and board scope under the title, where they are visible", async () => {
    server.use(
      http.get(`/api/workspaces/${SLUG}/teams/${TEAM_ID}`, () => HttpResponse.json(TEAM)),
      http.get(`/api/workspaces/${SLUG}/boards`, () => HttpResponse.json([])),
      http.get(`/api/workspaces/${SLUG}/config`, () =>
        HttpResponse.json({ pipeline_config: { version: 1, stages: [] }, version: 1 }),
      ),
    );

    renderWithProviders(
      <Routes>
        <Route path="/:slug/teams/:teamId" element={<TeamDetailPage />} />
      </Routes>,
      { routerProps: { initialEntries: [`/${SLUG}/teams/${TEAM_ID}`] } },
    );

    const title = await screen.findByRole("heading", { level: 1, name: "Squad One" });
    const head = title.closest("header")!;
    expect(head).toHaveTextContent(/1 member\b/i);
    expect(head).not.toHaveTextContent(/1 members/i);
    expect(head).toHaveTextContent(/all boards/i);
  });

  it("says a team has no members with a heading, one sentence and the one Add member action", async () => {
    server.use(
      http.get(`/api/workspaces/${SLUG}/teams/${TEAM_ID}`, () =>
        HttpResponse.json({ ...TEAM, members: [] }),
      ),
      http.get(`/api/workspaces/${SLUG}/boards`, () => HttpResponse.json([])),
      http.get(`/api/workspaces/${SLUG}/config`, () =>
        HttpResponse.json({ pipeline_config: { version: 1, stages: [] }, version: 1 }),
      ),
    );

    renderWithProviders(
      <Routes>
        <Route path="/:slug/teams/:teamId" element={<TeamDetailPage />} />
      </Routes>,
      { routerProps: { initialEntries: [`/${SLUG}/teams/${TEAM_ID}`] } },
    );

    const heading = await screen.findByRole("heading", { name: "No members yet" });
    const state = heading.closest("section")!;
    expect(within(state).getByText(/roles it may take/i)).toBeInTheDocument();
    expect(within(state).getByRole("button", { name: "Add member" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Add member" })).toHaveLength(1);
  });

  it("names a team that does not exist with a heading and a sentence", async () => {
    server.use(
      http.get(`/api/workspaces/${SLUG}/teams/${TEAM_ID}`, () =>
        HttpResponse.json({ detail: "gone" }, { status: 500 }),
      ),
      http.get(`/api/workspaces/${SLUG}/boards`, () => HttpResponse.json([])),
      http.get(`/api/workspaces/${SLUG}/config`, () =>
        HttpResponse.json({ pipeline_config: { version: 1, stages: [] }, version: 1 }),
      ),
    );

    renderWithProviders(
      <Routes>
        <Route path="/:slug/teams/:teamId" element={<TeamDetailPage />} />
      </Routes>,
      { routerProps: { initialEntries: [`/${SLUG}/teams/${TEAM_ID}`] } },
    );

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByRole("heading", { name: "Could not load the team" })).toBeInTheDocument();
  });

  it("links back to the runners as a real link", async () => {
    server.use(
      http.get(`/api/workspaces/${SLUG}/teams/${TEAM_ID}`, () => HttpResponse.json(TEAM)),
      http.get(`/api/workspaces/${SLUG}/boards`, () => HttpResponse.json([])),
      http.get(`/api/workspaces/${SLUG}/config`, () =>
        HttpResponse.json({ pipeline_config: { version: 1, stages: [] }, version: 1 }),
      ),
    );

    renderWithProviders(
      <Routes>
        <Route path="/:slug/teams/:teamId" element={<TeamDetailPage />} />
      </Routes>,
      { routerProps: { initialEntries: [`/${SLUG}/teams/${TEAM_ID}`] } },
    );

    expect(await screen.findByRole("link", { name: "Runners" })).toHaveAttribute(
      "href",
      `/${SLUG}/runner/runners`,
    );
  });
});
