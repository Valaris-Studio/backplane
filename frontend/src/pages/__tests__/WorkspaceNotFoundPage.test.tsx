// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it } from "vitest";
import { renderWithProviders, screen, waitFor } from "@/test/test-utils";
import i18n from "@/i18n/config";
import { WorkspaceNotFoundPage } from "../WorkspaceNotFoundPage";

afterEach(async () => {
  await i18n.changeLanguage("en");
  document.title = "";
});

describe("WorkspaceNotFoundPage", () => {
  it("takes focus, offers the way back to every workspace, and names the browser tab", async () => {
    renderWithProviders(<WorkspaceNotFoundPage />);
    const region = screen.getByRole("region", { name: "Workspace not found" });
    expect(region).toHaveFocus();
    expect(screen.getByRole("link", { name: "Back to your workspaces" })).toHaveAttribute("href", "/");
    await waitFor(() => expect(document.title).toBe("Workspace not found · Backplane"));
  });
});
