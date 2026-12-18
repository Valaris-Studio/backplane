// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { http, HttpResponse, server } from "@/test/msw-server";
import { renderWithProviders, screen, userEvent, within } from "@/test/test-utils";
import { ApiKeyList } from "../ApiKeyList";
import { McpConnectionList } from "../McpConnectionList";
import { WebhooksSection } from "../WebhooksSection";

const useGitReposMock = vi.hoisted(() => vi.fn());
vi.mock("@/features/git/api/use-git-repos", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useGitRepos: (...args: unknown[]) => useGitReposMock(...args),
}));

import { GitRepoList } from "@/features/git/components/GitRepoList";

// Empty, error and loading states share one shape (ENCARGO ruling 26.2): a
// heading naming what is missing or failed, one sentence, one way forward.
describe("settings states in the shared shape", () => {
  it("names an empty webhooks list and offers to add the first one", async () => {
    server.use(http.get("/api/workspaces/acme/webhooks", () => HttpResponse.json([])));
    renderWithProviders(<WebhooksSection slug="acme" />);

    expect(await screen.findByRole("heading", { level: 3, name: "No webhooks yet" })).toBeInTheDocument();
    expect(screen.getByText("Add your first destination and choose which events it receives.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /add webhook/i })).toBeInTheDocument();
  });

  it("names a webhooks load failure and retries", async () => {
    let failing = true;
    server.use(
      http.get("/api/workspaces/acme/webhooks", () =>
        failing ? new HttpResponse(null, { status: 500 }) : HttpResponse.json([]),
      ),
    );
    const user = userEvent.setup();
    renderWithProviders(<WebhooksSection slug="acme" />);

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByRole("heading", { level: 3 })).toHaveTextContent(/couldn.t load the webhooks/i);
    failing = false;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("heading", { level: 3, name: "No webhooks yet" })).toBeInTheDocument();
  });

  it("names an empty API key list and says what a key is for", async () => {
    server.use(http.get("/api/me/api-keys", () => HttpResponse.json([])));
    renderWithProviders(<ApiKeyList />);

    expect(await screen.findByRole("heading", { level: 3, name: "No API keys yet" })).toBeInTheDocument();
    expect(screen.getByText("Generate a key to let an MCP client act as you.")).toBeInTheDocument();
  });

  it("names an empty list of connected agents as a heading", async () => {
    server.use(http.get("/api/me/mcp-connections", () => HttpResponse.json([])));
    renderWithProviders(<McpConnectionList />);

    expect(await screen.findByRole("heading", { level: 3, name: "No agents connected yet" })).toBeInTheDocument();
  });

  it("titles a board with no repositories by what is missing, with the way to add one", () => {
    useGitReposMock.mockReturnValue({ data: [], isLoading: false });
    renderWithProviders(<GitRepoList slug="acme" boardId="board-1" />);

    expect(screen.getByRole("heading", { level: 2, name: "No repositories linked yet" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /add repository/i }).length).toBeGreaterThan(0);
  });

  it("says what is loading in the Git tab", () => {
    useGitReposMock.mockReturnValue({ data: undefined, isLoading: true });
    renderWithProviders(<GitRepoList slug="acme" boardId="board-1" />);

    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.getByRole("status")).toBeInTheDocument();
  });
});
