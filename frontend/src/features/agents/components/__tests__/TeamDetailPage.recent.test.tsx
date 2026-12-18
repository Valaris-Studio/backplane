// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import { Routes, Route } from "react-router-dom";
import { renderWithProviders, screen, within } from "@/test/test-utils";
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
      roles: ["implementer"],
      role_warnings: [],
      added_at: "2026-04-01T00:00:00Z",
    },
  ],
  created_at: "2026-04-01T00:00:00Z",
  updated_at: "2026-04-01T00:00:00Z",
};

function stage(role: string, llmStage: string) {
  return {
    role,
    discover: { strategy: "", column_type: "", column_type_exclude: "", filters: {} },
    claim: { participant_role: "", execution_action: "" },
    git: { action: "none", branch_prefix: "", create_pr: false, force_push_on_rework: false },
    llm: { enabled: true, stage: llmStage, tools: [], inject_directives: false, approval_enabled: false },
    sensors: [],
    on_success: {},
    on_failure: {},
  };
}

function serve() {
  server.use(
    http.get(`/api/workspaces/${SLUG}/teams/${TEAM_ID}`, () => HttpResponse.json(TEAM)),
    http.get(`/api/workspaces/${SLUG}/boards`, () => HttpResponse.json([])),
    http.get(`/api/workspaces/${SLUG}/config`, () =>
      HttpResponse.json({
        max_rework_attempts: 3,
        card_cooldown_hours: 1,
        commit_message_template: "",
        pr_description_template: "",
        pipeline_config: {
          version: 1,
          stages: [
            stage("implementer", "implement"),
            stage("triage", "triage"),
            stage("reviewer", "review"),
          ],
          scheduling: { priority_order: [], mode: "priority" },
        },
        version: 1,
      }),
    ),
  );
}

function render() {
  renderWithProviders(
    <Routes>
      <Route path="/:slug/teams/:teamId" element={<TeamDetailPage />} />
    </Routes>,
    { routerProps: { initialEntries: [`/${SLUG}/teams/${TEAM_ID}`] } },
  );
}

// The page used to carry a hidden TODO marker per role for a "recent activity"
// figure the API does not provide. The honest contract is what it shows: every
// role the pipeline defines, in words, filled or vacant, with its prompt stage.
describe("TeamDetailPage roles", () => {
  it("lists each pipeline role in words with its stage, filled or vacant as a lamp and a word", async () => {
    serve();
    render();

    const roles = await screen.findByRole("list", { name: "Roles" });
    const implementer = within(roles).getByRole("listitem", { name: "Implementer" });
    expect(implementer).toHaveTextContent("implement");
    expect(implementer).toHaveTextContent("coder-bot");
    expect(within(implementer).getByText("Filled").closest("[data-status]")).toHaveAttribute(
      "data-status",
      "done",
    );

    // A custom role reads as configured, and nobody holds it yet.
    const triage = within(roles).getByRole("listitem", { name: "triage" });
    expect(within(triage).getByText("Vacant").closest("[data-status]")).toHaveAttribute(
      "data-status",
      "idle",
    );
  });

  it("describes a role that has a sample description, as text and behind a focusable hint, framed as an example", async () => {
    serve();
    render();

    const roles = await screen.findByRole("list", { name: "Roles" });
    const reviewer = within(roles).getByRole("listitem", { name: "Reviewer" });
    const description = within(reviewer).getByText(/reviews pull requests/i);
    expect(description).toHaveTextContent(/example pipeline/i);
    expect(
      within(reviewer).getByRole("button", { name: /reviews pull requests/i }),
    ).toBeInTheDocument();
  });

  it("shows nothing, never a raw key, for a role without a description", async () => {
    serve();
    render();

    const roles = await screen.findByRole("list", { name: "Roles" });
    expect(roles).not.toHaveTextContent("roleDescriptions");
    const triage = within(roles).getByRole("listitem", { name: "triage" });
    expect(within(triage).queryByRole("button")).not.toBeInTheDocument();
  });
});
