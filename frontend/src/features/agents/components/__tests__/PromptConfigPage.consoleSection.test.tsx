// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { Routes, Route } from "react-router-dom";
import { renderWithProviders, screen, within } from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";
import { PromptConfigPage } from "../PromptConfigPage";

const SLUG = "test-ws";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function registerHandlers() {
  server.use(
    http.get(`/api/workspaces/${SLUG}/config`, () =>
      HttpResponse.json({
        max_rework_attempts: 3,
        card_cooldown_hours: 1,
        commit_message_template: "",
        pr_description_template: "",
        pipeline_config: {
          version: 1,
          stages: [
            { role: "planner", llm: { enabled: true, stage: "plan" }, lifecycle: [] },
            { role: "board_reconciler", llm: { enabled: true, stage: "reconcile" }, lifecycle: [] },
          ],
        },
        version: 1,
      }),
    ),
    http.get(`/api/workspaces/${SLUG}/prompt-configs/defaults`, () => HttpResponse.json([])),
    http.get(`/api/workspaces/${SLUG}/prompt-configs`, () => HttpResponse.json([])),
  );
}

function renderAt(path: string, entry: string) {
  return renderWithProviders(
    <Routes>
      <Route path={path} element={<PromptConfigPage />} />
    </Routes>,
    { routerProps: { initialEntries: [entry] } },
  );
}

describe("PromptConfigPage inside the runner console", () => {
  it("is a section of the console page: one page title, its own name as a section heading, a quiet way back", async () => {
    registerHandlers();
    renderAt("/:slug/runner/prompts", `/${SLUG}/runner/prompts`);

    const heading = await screen.findByRole("heading", { level: 2, name: /prompt configuration/i });
    expect(heading).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(screen.getByRole("link", { name: /runner/i })).toHaveAttribute("href", `/${SLUG}/runner/overview`);
    // Ruling 5: no descriptive subtitle under the title.
    expect(screen.queryByText(/customize the prompts/i)).toBeNull();
  });

  it("keeps its own page title when reached on its own, still without a subtitle", async () => {
    registerHandlers();
    renderAt("/:slug/agents/prompts", `/${SLUG}/agents/prompts`);

    expect(await screen.findByRole("heading", { level: 1, name: /prompt configuration/i })).toBeInTheDocument();
    expect(screen.queryByText(/customize the prompts/i)).toBeNull();
  });

  it("names every role one way: its display name when it has one, otherwise its identifier set as data", async () => {
    registerHandlers();
    renderAt("/:slug/runner/prompts", `/${SLUG}/runner/prompts`);

    const filters = await screen.findByRole("group", { name: /role/i });
    const translated = await within(filters).findByRole("button", { name: /^planner$/i });
    const raw = within(filters).getByRole("button", { name: /^board_reconciler$/i });

    // The built-in role reads in the interface face; the identifier is marked as data.
    expect(translated.querySelector(".font-data")).toBeNull();
    expect(within(raw).getByText("board_reconciler")).toHaveClass("font-data");
    // The section heading for that role follows the same rule.
    expect(
      within(screen.getByRole("heading", { level: 3, name: "board_reconciler" })).getByText("board_reconciler"),
    ).toHaveClass("font-data");
  });
});
