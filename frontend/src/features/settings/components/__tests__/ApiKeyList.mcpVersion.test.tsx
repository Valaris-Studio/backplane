// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import i18n from "@/i18n/config";
import { renderWithProviders, screen, userEvent, within } from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";
import { copyTextToClipboard } from "@/lib/clipboard";
import { composeMcpUpdatePrompt } from "@/features/mcp-onboarding/mcp-update-handoff";
import type { ApiKey } from "@/types/api-key";
import { ApiKeyList } from "../ApiKeyList";

vi.mock("@/lib/clipboard", () => ({ copyTextToClipboard: vi.fn() }));

// Each key shows which backplane-mcp its MCP server last reported, once it
// has reported at all, and offers the person a prompt for their agent when
// that server is behind the version this instance recommends.

function key(overrides: Partial<ApiKey> = {}): ApiKey {
  return {
    id: "key-1",
    name: "Laptop",
    key_prefix: "vlr_abcd",
    created_at: "2026-04-01T00:00:00Z",
    last_used_at: "2026-12-10T09:00:00Z",
    mcp_server_version: null,
    mcp_server_seen_at: null,
    mcp_update: null,
    ...overrides,
  };
}

const BEHIND = key({
  mcp_server_version: "0.10.5",
  mcp_server_seen_at: "2026-12-10T09:00:00Z",
  mcp_update: {
    running_version: "0.10.5",
    recommended_version: "0.10.6",
    message: "Backplane MCP 0.10.5 is running; this Backplane recommends 0.10.6.",
  },
});

async function renderKeys(keys: ApiKey[]) {
  server.use(http.get("/api/me/api-keys", () => HttpResponse.json(keys)));
  renderWithProviders(<ApiKeyList />);
  await screen.findByText(keys[0]!.name);
}

function row(name: string): HTMLElement {
  const found = screen.getByText(name).closest<HTMLElement>('[data-testid="api-key-row"]');
  expect(found, `row for ${name}`).not.toBeNull();
  return found!;
}

beforeEach(() => {
  vi.mocked(copyTextToClipboard).mockReset();
  vi.mocked(copyTextToClipboard).mockResolvedValue(true);
});

afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("ApiKeyList MCP server version", () => {
  it("shows nothing new for a key whose MCP server never reported", async () => {
    await renderKeys([key()]);

    expect(screen.queryByText(/MCP server/)).toBeNull();
    expect(screen.queryByText("Update available")).toBeNull();
    expect(screen.queryByRole("button", { name: /copy message/i })).toBeNull();
  });

  it("treats an older backend that sends no MCP fields like a key that never reported", async () => {
    await renderKeys([
      {
        id: "key-1",
        name: "Laptop",
        key_prefix: "vlr_abcd",
        created_at: "2026-04-01T00:00:00Z",
        last_used_at: null,
      },
    ]);

    expect(screen.queryByText(/MCP server/)).toBeNull();
  });

  it("shows the version a current MCP server reported, without an update state", async () => {
    await renderKeys([
      key({ mcp_server_version: "0.10.6", mcp_server_seen_at: "2026-12-10T09:00:00Z" }),
    ]);

    expect(within(row("Laptop")).getByText("MCP server 0.10.6")).toBeInTheDocument();
    expect(screen.queryByText("Update available")).toBeNull();
    expect(screen.queryByRole("button", { name: /copy message/i })).toBeNull();
  });

  it("says the MCP server is older than 0.10.5 when it could not report its version", async () => {
    await renderKeys([key({ mcp_server_seen_at: "2026-12-10T09:00:00Z" })]);

    expect(
      within(row("Laptop")).getByText("MCP server older than 0.10.5"),
    ).toBeInTheDocument();
  });

  // `unknown` comes from a source checkout or a header the backend could not
  // read; neither is a version worth printing.
  it.each([
    ["en", "unknown", "MCP server, version unknown"],
    ["en", "0.10.6rc1", "MCP server, version unknown"],
    ["es", "unknown", "Servidor MCP, versión desconocida"],
    ["pt-BR", "unknown", "Servidor MCP, versão desconhecida"],
  ])("in %s says the version is unknown for %j", async (locale, version, wording) => {
    await i18n.changeLanguage(locale);
    await renderKeys([
      key({ mcp_server_version: version, mcp_server_seen_at: "2026-12-10T09:00:00Z" }),
    ]);

    expect(within(row("Laptop")).getByText(wording)).toBeInTheDocument();
    expect(
      within(row("Laptop")).queryByText(i18n.t("settings.apiKeyMcp.serverVersion", { version })),
    ).toBeNull();
  });

  it("shows the update state and the recommended version for a key that is behind", async () => {
    await renderKeys([BEHIND]);

    const laptop = row("Laptop");
    expect(within(laptop).getByText("MCP server 0.10.5")).toBeInTheDocument();
    expect(within(laptop).getByText("Update available")).toBeInTheDocument();
    expect(within(laptop).getByText("Backplane recommends 0.10.6.")).toBeInTheDocument();
    expect(
      within(laptop).getByRole("button", { name: "Copy message for your agent: Laptop" }),
    ).toBeInTheDocument();
  });

  it("copies the English update prompt for that key and confirms it", async () => {
    const user = userEvent.setup();
    await renderKeys([BEHIND]);

    await user.click(screen.getByRole("button", { name: "Copy message for your agent: Laptop" }));

    expect(copyTextToClipboard).toHaveBeenCalledWith(
      composeMcpUpdatePrompt({
        keyName: "Laptop",
        keyPrefix: "vlr_abcd",
        runningVersion: "0.10.5",
        recommendedVersion: "0.10.6",
      }),
    );
    expect(within(row("Laptop")).getByRole("status")).toHaveTextContent("Message copied.");
  });

  it("copies from the keyboard", async () => {
    const user = userEvent.setup();
    await renderKeys([BEHIND]);

    const copyButton = screen.getByRole("button", { name: "Copy message for your agent: Laptop" });
    copyButton.focus();
    await user.keyboard("{Enter}");

    expect(copyTextToClipboard).toHaveBeenCalledTimes(1);
  });

  it("confirms nothing when the copy fails (the clipboard helper reports it)", async () => {
    vi.mocked(copyTextToClipboard).mockResolvedValue(false);
    const user = userEvent.setup();
    await renderKeys([BEHIND]);

    await user.click(screen.getByRole("button", { name: "Copy message for your agent: Laptop" }));

    expect(copyTextToClipboard).toHaveBeenCalledTimes(1);
    expect(within(row("Laptop")).getByRole("status")).toHaveTextContent("");
  });

  it("composes the not-reported wording into the prompt for a server too old to report", async () => {
    const user = userEvent.setup();
    await renderKeys([
      key({
        mcp_server_seen_at: "2026-12-10T09:00:00Z",
        mcp_update: {
          running_version: null,
          recommended_version: "0.10.6",
          message: "An older Backplane MCP server (before 0.10.5) is running.",
        },
      }),
    ]);

    await user.click(screen.getByRole("button", { name: "Copy message for your agent: Laptop" }));

    expect(vi.mocked(copyTextToClipboard).mock.lastCall?.[0]).toMatch(/older than 0\.10\.5/);
  });

  it("offers no message when the recommended version is not a release", async () => {
    await renderKeys([
      key({
        mcp_server_version: "0.10.5",
        mcp_server_seen_at: "2026-12-10T09:00:00Z",
        mcp_update: {
          running_version: "0.10.5",
          recommended_version: "latest",
          message: "Backplane MCP 0.10.5 is running; this Backplane recommends latest.",
        },
      }),
    ]);

    expect(within(row("Laptop")).getByText("Update available")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /copy message/i })).toBeNull();
  });

  it("keeps every row's delete button", async () => {
    await renderKeys([BEHIND, key({ id: "key-2", name: "Desktop" })]);

    expect(screen.getAllByRole("button", { name: /delete api key/i })).toHaveLength(2);
  });
});
