// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it } from "vitest";
import i18n from "@/i18n/config";
import { workspaceTrail, type TrailNames, type TrailParams } from "../route-trail";

function trail(pathname: string, params: TrailParams = {}, names: TrailNames = {}) {
  return workspaceTrail({ pathname, slug: pathname.split("/")[1]!, params, names, t: i18n.t });
}

function labels(pathname: string, params?: TrailParams, names?: TrailNames) {
  return trail(pathname, params, names).crumbs.map((crumb) => crumb.label);
}

afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("workspaceTrail", () => {
  it("names the workspace by its name, never its slug", () => {
    expect(labels("/acme", {}, { workspace: "Acme Platform" })).toEqual(["Workspaces", "Acme Platform"]);
    expect(labels("/acme")).toEqual(["Workspaces", "Workspace"]);
  });

  it("goes four levels deep on a board and stops at the board, whose tab names the browser tab", () => {
    const board = trail("/acme/boards/plataforma-cauce/kanban", { boardId: "plataforma-cauce" }, { workspace: "Acme Platform", board: "Plataforma Cauce" });
    expect(board.crumbs.map((crumb) => [crumb.label, crumb.to])).toEqual([
      ["Workspaces", "/"],
      ["Acme Platform", "/acme"],
      ["Boards", "/acme/boards"],
      ["Plataforma Cauce", "/acme/boards/plataforma-cauce"],
    ]);
    expect(board.titleParts).toEqual(["Kanban", "Plataforma Cauce", "Acme Platform"]);
  });

  // The runners console and its runners tab share a word; the tab says it once.
  it("never repeats a word back to back in the browser tab's name", () => {
    const runners = trail("/acme/runner/runners", {}, { workspace: "Acme Platform" });
    expect(runners.titleParts).toEqual(["Runners", "Acme Platform"]);
    expect(runners.crumbs.map((crumb) => crumb.to)).toEqual(["/", "/acme", "/acme/runner", "/acme/runner/runners"]);
  });

  it("shows a generic word, not the id, while a board's name is not loaded", () => {
    expect(labels("/acme/boards/7f3c1a90/kanban", { boardId: "7f3c1a90" })).toEqual(["Workspaces", "Workspace", "Boards", "Board"]);
  });

  it("speaks the reader's language for every section, matching the rail and tabs", async () => {
    await i18n.changeLanguage("es");
    expect(labels("/acme/runner/overview", {}, { workspace: "Acme" })).toEqual(["Espacios de trabajo", "Acme", "Runners", "Resumen"]);
    expect(labels("/acme/approvals", {}, { workspace: "Acme" }).at(-1)).toBe("Aprobaciones");
    expect(trail("/acme/merge-queue", {}, { workspace: "Acme" }).titleParts).toEqual(["Cola de merge", "Acme"]);
  });

  it("names an execution generically and skips the address segment that has no page", () => {
    const execution = trail("/acme/runner/executions/7f3c1a90-0000-4000-8000-000000000001", { executionId: "7f3c1a90-0000-4000-8000-000000000001" });
    expect(execution.crumbs.map((crumb) => crumb.label)).toEqual(["Workspaces", "Workspace", "Runners", "Execution"]);
    expect(execution.crumbs.some((crumb) => crumb.label.includes("7f3c1a90"))).toBe(false);
  });

  it("uses cached names for runners, teams and loop templates", () => {
    expect(labels("/acme/runner/runners/a-1", { agentId: "a-1" }, { agent: "laptop-sofia" }).at(-1)).toBe("laptop-sofia");
    expect(labels("/acme/teams/t-1", { teamId: "t-1" }, { team: "Frontend crew" }).slice(2)).toEqual(["Frontend crew"]);
    expect(labels("/acme/runner/loops/release-train", { templateRef: "release-train" }).at(-1)).toBe("Loop template");
  });

  it("names a loop template's tab in the reader's language, never by its address segment", async () => {
    await i18n.changeLanguage("es");
    for (const tab of ["profile", "prompts", "slots", "rails", "contract", "versions", "sharing"]) {
      const template = trail(`/acme/runner/loops/coding-loop/${tab}`, { templateRef: "coding-loop" }, { workspace: "Acme", template: "Coding loop" });
      const label = template.crumbs.at(-1)!.label;
      expect(label).toBe(i18n.t(`loopTemplates.detail.tabs.${tab}`));
      expect(label).not.toBe(tab);
      expect(template.titleParts[0]).toBe(label);
    }
  });

  it("keeps a session's title verbatim", () => {
    const session = trail("/acme/sessions/s-1", { sessionId: "s-1" }, { session: "rotate the staging password" });
    expect(session.crumbs.at(-1)).toMatchObject({ label: "rotate the staging password", verbatim: true });
  });

  it("humanizes an unmapped static segment rather than dropping it", () => {
    expect(labels("/acme/some-unmapped-segment").at(-1)).toBe("some unmapped segment");
  });
});
