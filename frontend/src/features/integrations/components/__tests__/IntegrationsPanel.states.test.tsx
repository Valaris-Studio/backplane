// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from "vitest";
import { http, HttpResponse, server } from "@/test/msw-server";
import { renderWithProviders, screen, userEvent, within } from "@/test/test-utils";
import { IntegrationsPanel } from "../IntegrationsPanel";

const roleState = vi.hoisted(() => ({ isAdmin: true, isError: false }));
vi.mock("@/hooks/useWorkspaceAdmin", () => ({
  useWorkspaceAdmin: () => ({ isAdmin: roleState.isAdmin, isLoading: false, isError: roleState.isError }),
}));

beforeEach(() => {
  roleState.isError = false;
});

const SLUG = "acme";
const LIST_URL = `/api/workspaces/${SLUG}/git-connections`;

describe("IntegrationsPanel states", () => {
  it("names a load failure and offers to try again", async () => {
    roleState.isAdmin = true;
    let attempts = 0;
    server.use(
      http.get(LIST_URL, () => {
        attempts += 1;
        return attempts === 1 ? new HttpResponse(null, { status: 500 }) : HttpResponse.json([]);
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<IntegrationsPanel slug={SLUG} />);

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByRole("heading", { level: 3, name: "Couldn't load the Git connections" })).toBeInTheDocument();
    expect(alert).toHaveTextContent("Check your connection and try again.");
    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(
      await screen.findByRole("heading", { level: 3, name: "No git account connected yet" }),
    ).toBeInTheDocument();
  });

  it("explains to a member why the connection controls are off", async () => {
    roleState.isAdmin = false;
    server.use(http.get(LIST_URL, () => HttpResponse.json([])));
    renderWithProviders(<IntegrationsPanel slug={SLUG} />);

    expect(
      await screen.findByText("Only admins and owners can connect, verify or disconnect accounts."),
    ).toBeInTheDocument();
  });

  it("says the role could not be checked when the role read fails, never that the person lacks it", async () => {
    roleState.isAdmin = false;
    roleState.isError = true;
    server.use(http.get(LIST_URL, () => HttpResponse.json([])));
    renderWithProviders(<IntegrationsPanel slug={SLUG} />);

    expect(
      await screen.findByText(
        "Couldn't check your role in this workspace, so connecting, verifying and disconnecting are off. Reload the page to try again.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/only admins and owners can connect/i)).not.toBeInTheDocument();
  });

  it("says in words why connecting is unavailable when this instance cannot store credentials", async () => {
    roleState.isAdmin = true;
    server.use(
      http.get(LIST_URL, () => HttpResponse.json([])),
      http.get("/api/integrations/config-status", () =>
        HttpResponse.json({ github_oauth_configured: false, token_storage_configured: false }),
      ),
    );
    renderWithProviders(<IntegrationsPanel slug={SLUG} />);

    expect(await screen.findByText("GitHub OAuth not configured by platform admin.")).toBeVisible();
    expect(
      screen.getByText(
        "Token storage is not configured on this deployment. Ask whoever operates your Backplane instance to set INTEGRATIONS_TOKEN_KEY.",
      ),
    ).toBeVisible();
  });

  it("does not show an admin the members' explanation", async () => {
    roleState.isAdmin = true;
    server.use(http.get(LIST_URL, () => HttpResponse.json([])));
    renderWithProviders(<IntegrationsPanel slug={SLUG} />);

    await screen.findByText("No git account connected yet");
    expect(screen.queryByText(/only admins and owners can connect/i)).not.toBeInTheDocument();
  });

  it("is a titled section the settings page can jump to", async () => {
    roleState.isAdmin = true;
    server.use(http.get(LIST_URL, () => HttpResponse.json([])));
    renderWithProviders(<IntegrationsPanel slug={SLUG} />);

    const section = await screen.findByRole("region", { name: "Git connections" });
    expect(section).toHaveAttribute("id", "integrations");
  });
});
