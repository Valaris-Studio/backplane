// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import type { GitConnection, GitRepo } from "@/types/git";

// Ruling 29.3: a select that shows a value is named by its field's words
// followed by that value, and the value is read once. One case per select
// in settings, the Git tab and the token dialog.
vi.mock("@/features/git/api/use-git-repos", () => ({
  useCreateGitRepo: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateGitRepo: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteGitRepo: () => ({ mutate: vi.fn(), isPending: false }),
}));

const connections = vi.hoisted(() => ({ current: [] as GitConnection[] }));
vi.mock("@/features/integrations/api/use-git-connections", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useGitConnections: () => ({ data: connections.current, isLoading: false }),
}));

import { RelevanceSelector } from "@/features/notifications/components/RelevanceSelector";
import { GitRepoEditor } from "@/features/git/components/GitRepoEditor";
import { CreateGitRepoDialog } from "@/features/git/components/CreateGitRepoDialog";
import { AddTokenConnectionDialog } from "@/features/integrations/components/AddTokenConnectionDialog";

function gitHubConnection(id: string, login: string): GitConnection {
  return {
    id,
    workspace_id: "ws-1",
    provider: "github",
    account_login: login,
    account_type: "user",
    auth_kind: "oauth",
    scopes: ["repo"],
    expires_at: null,
    base_url: null,
    last_verified_at: null,
    last_error: null,
    scopes_confirmed: true,
    connected_by: "u1",
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-01T00:00:00Z",
  };
}

const REPO: GitRepo = {
  id: "repo-1",
  slug: "backend",
  board_id: "board-1",
  workspace_id: "ws-1",
  name: "orbit-tools",
  url: "https://github.com/acme/orbit-tools",
  provider: "github",
  default_branch: "main",
  integration_branch: null,
  connection_id: null,
  description: "",
  added_by: "u1",
  created_at: "2026-04-01T00:00:00Z",
  updated_at: "2026-04-01T00:00:00Z",
};

/** The select's name is exactly `words value`, so the value is read once. */
async function expectSelectNamed(words: string, value: string) {
  const trigger = await screen.findByRole("button", {
    name: new RegExp("^" + words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b"),
  });
  expect(trigger).toHaveAccessibleName(words + " " + value);
}

beforeEach(() => {
  connections.current = [];
});

describe("select names in settings and Git", () => {
  it("notification relevance: its label, then the scope it shows", async () => {
    renderWithProviders(
      <RelevanceSelector value="watching" onChange={() => {}} />,
    );

    await expectSelectNamed(
      "What to notify me about",
      "Only what's relevant to me",
    );
  });

  it("repository editor: provider and credential, each with the value it shows", async () => {
    renderWithProviders(
      <GitRepoEditor
        repo={REPO}
        slug="acme"
        boardId="board-1"
        open
        onOpenChange={() => {}}
        isAdmin
      />,
    );

    await expectSelectNamed("Select provider", "GitHub");
    await expectSelectNamed("Credential", "None, use the platform default");
  });

  it("new repository: provider with its value", async () => {
    renderWithProviders(
      <CreateGitRepoDialog
        slug="acme"
        boardId="board-1"
        open
        onOpenChange={() => {}}
      />,
    );

    await expectSelectNamed("Select provider", "GitHub");
  });

  it("new repository: the account picker reads its prompt once, after the question it answers", async () => {
    connections.current = [
      gitHubConnection("c1", "octo"),
      gitHubConnection("c2", "acme-bot"),
    ];
    renderWithProviders(
      <CreateGitRepoDialog
        slug="acme"
        boardId="board-1"
        open
        onOpenChange={() => {}}
      />,
    );

    const picker = await screen.findByRole("button", {
      name: /^Connected a git account\?/,
    });
    expect(picker).toHaveAccessibleName(
      "Connected a git account? Choose an account",
    );
  });

  it("access token dialog: provider with its value", async () => {
    renderWithProviders(
      <AddTokenConnectionDialog slug="acme" open onOpenChange={() => {}} />,
    );

    await expectSelectNamed("Provider", "GitHub");
  });
});
