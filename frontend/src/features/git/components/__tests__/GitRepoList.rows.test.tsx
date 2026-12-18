// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders, screen, userEvent, within } from "@/test/test-utils";
import type { GitRepo } from "@/types/git";

const useGitReposMock = vi.fn();
vi.mock("@/features/git/api/use-git-repos", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useGitRepos: (...args: unknown[]) => useGitReposMock(...args),
}));

import { GitRepoList } from "../GitRepoList";

function makeRepo(overrides: Partial<GitRepo> = {}): GitRepo {
  return {
    id: "repo-1",
    slug: "backplane",
    name: "backplane",
    provider: "github",
    url: "https://github.com/acme/backplane",
    default_branch: "main",
    integration_branch: null,
    connection_id: null,
    description: "The platform itself",
    board_id: "board-1",
    workspace_id: "ws-1",
    added_by: "user-1",
    created_at: "2026-04-24T00:00:00Z",
    updated_at: "2026-04-24T00:00:00Z",
    ...overrides,
  };
}

beforeEach(() => {
  useGitReposMock.mockReturnValue({
    data: [makeRepo(), makeRepo({ id: "repo-2", name: "runner", url: "https://gitlab.com/acme/runner", provider: "gitlab", default_branch: "trunk" })],
    isLoading: false,
  });
});

describe("GitRepoList rows", () => {
  it("lists each repository as a row of a list", () => {
    renderWithProviders(<GitRepoList slug="acme" boardId="board-1" />);

    const list = screen.getByRole("list", { name: "Git repositories" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
  });

  it("makes the row's main target a button named for the repository, with its link beside it, never inside", () => {
    renderWithProviders(<GitRepoList slug="acme" boardId="board-1" />);

    const edit = screen.getByRole("button", { name: /^Edit backplane/ });
    const link = screen.getByRole("link", { name: /Open backplane/ });
    expect(link).toHaveAttribute("href", "https://github.com/acme/backplane");
    expect(edit.contains(link)).toBe(false);
    expect(link.closest("button")).toBeNull();
  });

  it("tells assistive technology the row's facts, description and address, not only its name", () => {
    renderWithProviders(<GitRepoList slug="acme" boardId="board-1" />);

    const edit = screen.getByRole("button", { name: "Edit backplane" });
    expect(edit).toHaveAccessibleDescription(/GitHub/);
    expect(edit).toHaveAccessibleDescription(/main/);
    expect(edit).toHaveAccessibleDescription(/The platform itself/);
    expect(edit).toHaveAccessibleDescription(/https:\/\/github\.com\/acme\/backplane/);
  });

  it("shows the address in full, scheme included, and names the link with the text on screen", () => {
    useGitReposMock.mockReturnValue({
      data: [makeRepo({ url: "http://git.internal/acme/backplane" })],
      isLoading: false,
    });
    renderWithProviders(<GitRepoList slug="acme" boardId="board-1" />);

    const link = screen.getByRole("link", { name: /Open backplane on GitHub/ });
    expect(link).toHaveTextContent("http://git.internal/acme/backplane");
    expect(link).toHaveAccessibleName(/http:\/\/git\.internal\/acme\/backplane/);
  });

  // Ruling 29.3: the visible words are part of the name. The button shows the
  // repository's name and adds the verb for assistive technology only; the
  // facts beside it are its description, not text inside it.
  it("names the row's button with the text it shows plus the verb, not a label that replaces it", () => {
    renderWithProviders(<GitRepoList slug="acme" boardId="board-1" />);

    const edit = screen.getByRole("button", { name: "Edit backplane" });
    expect(edit).not.toHaveAttribute("aria-label");
    expect(edit).toHaveTextContent(/^Edit backplane$/);
    expect(edit).not.toHaveTextContent(/GitHub|main/);
  });

  it("states provider and default branch in words on the row", () => {
    renderWithProviders(<GitRepoList slug="acme" boardId="board-1" />);

    const row = screen.getByRole("button", { name: /^Edit runner/ }).closest("li") as HTMLElement;
    expect(within(row).getByText("GitLab")).toBeInTheDocument();
    expect(within(row).getByText("trunk")).toBeInTheDocument();
  });

  it("opens the editor from the row's button", async () => {
    const user = userEvent.setup();
    renderWithProviders(<GitRepoList slug="acme" boardId="board-1" />);

    await user.click(screen.getByRole("button", { name: /^Edit backplane/ }));

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });
});
