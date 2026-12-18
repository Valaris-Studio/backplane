// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BrowserRouter } from "react-router-dom";
import "@/i18n/config";
import type { Workspace } from "@/types/workspace";
import { WorkspaceDirectoryRow } from "../WorkspaceDirectoryRow";

function renderPersistedWorkspace(slug: string) {
  const workspace: Workspace = {
    id: "workspace-1",
    name: "Persisted workspace",
    slug,
    created_by: "user-1",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
  render(
    <BrowserRouter>
      <table><tbody><WorkspaceDirectoryRow workspace={workspace} now={new Date("2026-02-01T00:00:00Z")} /></tbody></table>
    </BrowserRouter>,
  );
  return screen.getByRole("link", { name: /persisted workspace/i }) as HTMLAnchorElement;
}

describe("persisted workspace browser navigation", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", "/");
  });

  it.each(["\\example.invalid", "\\\\example.invalid", "/\\example.invalid"])(
    "keeps a stored workspace address %j on the current origin, whether followed natively or by the router",
    async (slug) => {
      const origin = window.location.origin;
      const link = renderPersistedWorkspace(slug);

      // The resolved href is what a new tab, a copied link or a middle click would open.
      expect(new URL(link.href).origin).toBe(origin);

      await userEvent.click(link);

      expect(window.location.origin).toBe(origin);
      expect(window.location.pathname).toBe(`/${encodeURIComponent(slug)}`);
    },
  );

  it("preserves ordinary workspace navigation", async () => {
    const link = renderPersistedWorkspace("acme-platform");

    await userEvent.click(link);

    await waitFor(() => expect(window.location.pathname).toBe("/acme-platform"));
  });
});
