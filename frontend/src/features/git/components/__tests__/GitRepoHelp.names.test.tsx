// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import type { GitRepo } from "@/types/git";

// The help beside a field opens a panel, so it is a button (ruling 29.2,
// case 3). It is named for the help it gives, not with the field's own
// placeholder: "About the provider", never a second "Select provider".
vi.mock("@/features/git/api/use-git-repos", () => ({
  useCreateGitRepo: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateGitRepo: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteGitRepo: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/features/integrations/api/use-git-connections", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useGitConnections: () => ({ data: [], isLoading: false }),
}));

import { GitRepoEditor } from "../GitRepoEditor";
import { CreateGitRepoDialog } from "../CreateGitRepoDialog";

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

async function expectHelpButton(name: string) {
  const help = await screen.findByRole("button", { name });
  expect(help).toHaveAttribute("aria-haspopup", "dialog");
}

describe("help beside the Git fields", () => {
  it("repository editor: help on the provider and on branch protection, each named for its help", async () => {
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

    await expectHelpButton("About the provider");
    await expectHelpButton("About branch protection");
    expect(
      screen.queryByRole("button", { name: "Select provider" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Default branch" }),
    ).not.toBeInTheDocument();
  });

  it("new repository: help on the provider, named for its help", async () => {
    renderWithProviders(
      <CreateGitRepoDialog
        slug="acme"
        boardId="board-1"
        open
        onOpenChange={() => {}}
      />,
    );

    await expectHelpButton("About the provider");
    expect(
      screen.queryByRole("button", { name: "Select provider" }),
    ).not.toBeInTheDocument();
  });
});
