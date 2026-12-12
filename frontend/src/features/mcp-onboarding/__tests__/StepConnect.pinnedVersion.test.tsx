// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { screen, userEvent, waitFor } from "@/test/test-utils";
import { delay } from "msw";
import { server, http, HttpResponse } from "@/test/msw-server";
import type { QueryClient } from "@tanstack/react-query";
import { copyTextToClipboard } from "@/lib/clipboard";
import { platformConfigKeys } from "@/lib/query-keys";
import {
  mockApiKeys,
  mockCreateApiKey,
  mockMe,
  mockRecommendedMcpVersion,
  renderWizard,
  stubMatchMedia,
  wizardQueryClient,
} from "./wizard-harness";

vi.mock("@/lib/clipboard", () => ({ copyTextToClipboard: vi.fn() }));

// The wizard writes the instance's recommended backplane-mcp version pinned,
// so a fresh install starts on it and later learns of newer ones. Until the
// recommendation is known (loading, failed, or none) both artifacts stay on
// today's unpinned package, and they always name the same package.

beforeEach(() => {
  stubMatchMedia(true);
  mockMe();
  mockApiKeys([]);
  mockCreateApiKey();
  vi.mocked(copyTextToClipboard).mockResolvedValue(true);
});

afterEach(() => stubMatchMedia(false));

async function reachConnectStep(queryClient?: QueryClient) {
  const user = userEvent.setup();
  renderWizard(undefined, queryClient);
  await user.click(await screen.findByTestId("wizard-next"));
  await user.click(await screen.findByTestId("wizard-next"));
  await screen.findByTestId("wizard-step-key");
  await user.click(await screen.findByTestId("wizard-create-key"));
  await screen.findByTestId("wizard-raw-key");
  await user.click(screen.getByTestId("wizard-next"));
  await screen.findByTestId("wizard-step-connect");
  await user.click(screen.getByTestId("wizard-advanced-toggle"));
  await screen.findByTestId("wizard-mcp-json");
  return user;
}

// Waiting on the query itself: a fallback that is already on screen while the
// request is in flight would otherwise pass before the answer is applied.
async function recommendationSettles(queryClient: QueryClient, status: "success" | "error") {
  await waitFor(() =>
    expect(queryClient.getQueryState(platformConfigKeys.mcpServer())?.status).toBe(status),
  );
}

function jsonArgs(): string[] {
  const json = screen.getByTestId("wizard-mcp-json").textContent ?? "";
  return (JSON.parse(json) as { mcpServers: { valaris: { args: string[] } } })
    .mcpServers.valaris.args;
}

function expectBothArtifactsName(packageSpec: string) {
  expect(screen.getByTestId("wizard-agent-message")).toHaveTextContent(
    `uvx ${packageSpec}`,
  );
  expect(jsonArgs()).toEqual([packageSpec]);
}

describe("StepConnect with the instance's recommended version", () => {
  it("pins the recommended version in the message and the JSON", async () => {
    mockRecommendedMcpVersion("0.10.5");
    await reachConnectStep();

    await waitFor(() => expectBothArtifactsName("backplane-mcp==0.10.5"));
    expect(screen.getByTestId("wizard-agent-message")).toHaveTextContent(/pinned/i);
  });

  it("copies the pinned text it shows", async () => {
    mockRecommendedMcpVersion("0.10.5");
    const user = await reachConnectStep();
    await waitFor(() => expectBothArtifactsName("backplane-mcp==0.10.5"));

    await user.click(screen.getByRole("button", { name: "Copy the message for your agent" }));
    const copied = vi.mocked(copyTextToClipboard).mock.lastCall?.[0];
    expect(copied).toBe(screen.getByTestId("wizard-agent-message").textContent);
    expect(copied).toContain("`uvx backplane-mcp==0.10.5`");
  });

  it("asks for the recommendation as soon as the wizard opens", async () => {
    const requested = vi.fn();
    server.use(
      http.get("/api/config/mcp-server", () => {
        requested();
        return HttpResponse.json({ recommended_version: "0.10.5" });
      }),
    );
    renderWizard();
    await screen.findByTestId("wizard-pane");
    await waitFor(() => expect(requested).toHaveBeenCalled());
    expect(screen.queryByTestId("wizard-step-connect")).toBeNull();
  });
});

describe("StepConnect without a recommended version", () => {
  it("stays unpinned when the instance recommends none", async () => {
    mockRecommendedMcpVersion(null);
    const queryClient = wizardQueryClient();
    await reachConnectStep(queryClient);
    await recommendationSettles(queryClient, "success");

    expectBothArtifactsName("backplane-mcp");
    expect(screen.getByTestId("wizard-agent-message")).not.toHaveTextContent("==");
  });

  it("stays unpinned when the request fails", async () => {
    server.use(
      http.get("/api/config/mcp-server", () =>
        HttpResponse.json({ detail: "boom" }, { status: 500 }),
      ),
    );
    const queryClient = wizardQueryClient();
    await reachConnectStep(queryClient);
    await recommendationSettles(queryClient, "error");

    expectBothArtifactsName("backplane-mcp");
  });

  it("stays unpinned and consistent while the request is still loading", async () => {
    server.use(
      http.get("/api/config/mcp-server", async () => {
        await delay("infinite");
        return HttpResponse.json({ recommended_version: "0.10.5" });
      }),
    );
    const queryClient = wizardQueryClient();
    await reachConnectStep(queryClient);
    expect(queryClient.getQueryState(platformConfigKeys.mcpServer())?.status).toBe("pending");

    expectBothArtifactsName("backplane-mcp");
  });
});
