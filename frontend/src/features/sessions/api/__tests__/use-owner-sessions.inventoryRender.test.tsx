// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { workspaceKeys } from "@/lib/query-keys";
import { act, createTestQueryClient, renderWithProviders, screen } from "@/test/test-utils";
import { useOwnerSessionWorkspaceInventory } from "../use-owner-sessions";

afterEach(() => vi.restoreAllMocks());

function InventoryReader() {
  const inventory = useOwnerSessionWorkspaceInventory();
  return <p>{inventory?.status ?? "none"}</p>;
}

// Stands in for the rail's workspace switcher, which builds the shared inventory query while it renders.
function InventoryOpener() {
  useQuery({ queryKey: workspaceKeys.all, queryFn: () => new Promise<never>(() => {}) });
  return null;
}

function Page() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <InventoryReader />
      <button type="button" onClick={() => setOpen(true)}>Open switcher</button>
      {open ? <InventoryOpener /> : null}
    </>
  );
}

describe("the owner sessions' workspace inventory", () => {
  it("does not update its reader while another component is rendering the inventory query", async () => {
    const reactWarning = vi.spyOn(console, "error").mockImplementation(() => {});
    renderWithProviders(<Page />, { queryClient: createTestQueryClient() });

    await act(async () => screen.getByRole("button", { name: "Open switcher" }).click());

    const renderPhaseUpdates = reactWarning.mock.calls.filter(([message]) =>
      String(message).includes("Cannot update a component"),
    );
    expect(renderPhaseUpdates).toEqual([]);
  });

  it("still follows the inventory as its request settles", async () => {
    function InventoryLoader() {
      useQuery({ queryKey: workspaceKeys.all, queryFn: async () => [] });
      return null;
    }
    renderWithProviders(
      <>
        <InventoryReader />
        <InventoryLoader />
      </>,
      { queryClient: createTestQueryClient() },
    );

    expect(await screen.findByText("success")).toBeInTheDocument();
  });
});
