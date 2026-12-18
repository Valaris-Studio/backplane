// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route, Routes, useLocation } from "react-router-dom";
import { renderWithProviders, screen, stubReducedMotion, userEvent, waitFor, within } from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";
import { stubAuthModes } from "@/features/sessions/__tests__/fixtures";
import i18n from "@/i18n/config";

vi.mock("@/hooks/use-websocket", () => ({
  useWebSocket: () => ({ status: "connected", subscribe: () => () => {} }),
  useWebSocketEvent: () => {},
}));

import { GoToProvider } from "../GoToProvider";
import { GoToTrigger } from "../GoToTrigger";

const WORKSPACE = { created_by: "u1", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" };
const BOARD = { description: "", tags: [], workspace_id: "w-acme", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" };

let boardReads = 0;
let workspaceReads = 0;

function Where() {
  const location = useLocation();
  return <p data-testid="location">{location.pathname + location.search}</p>;
}

function renderPalette() {
  renderWithProviders(
    <Routes>
      <Route
        path="*"
        element={
          <GoToProvider workspace="acme">
            <GoToTrigger />
            <textarea aria-label="Draft" />
            <Where />
          </GoToProvider>
        }
      />
    </Routes>,
    { routerProps: { initialEntries: ["/acme/notes"] } },
  );
}

async function openWithTrigger() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Search or go to…" }));
  const input = await screen.findByRole("combobox", { name: "Search destinations, boards and workspaces" });
  return { user, input };
}

function options() {
  return screen.getAllByRole("option").map((option) => option.textContent?.trim());
}

beforeEach(() => {
  stubReducedMotion(true);
  boardReads = 0;
  workspaceReads = 0;
  stubAuthModes(true);
  server.use(
    http.get("/api/workspaces/acme/boards", () => {
      boardReads += 1;
      return HttpResponse.json([
        { ...BOARD, id: "b-1", slug: "plataforma-cauce", name: "Plataforma Cauce" },
        { ...BOARD, id: "b-2", slug: null, name: "Señuelo", is_frozen: true },
      ]);
    }),
    http.get("/api/workspaces", () => {
      workspaceReads += 1;
      return HttpResponse.json([
        { ...WORKSPACE, id: "w-acme", slug: "acme", name: "Acme Platform" },
        { ...WORKSPACE, id: "w-lab", slug: "lab", name: "Laboratorio Interno" },
      ]);
    }),
  );
});

afterEach(async () => {
  stubReducedMotion(false);
  await i18n.changeLanguage("en");
});

describe("Go-to palette", () => {
  it("reads boards and workspaces only once it opens", async () => {
    renderPalette();
    await new Promise((settle) => setTimeout(settle, 50));
    expect(boardReads + workspaceReads).toBe(0);
    await openWithTrigger();
    await waitFor(() => expect(boardReads).toBe(1));
    expect(workspaceReads).toBe(1);
  });

  it("groups this workspace's destinations, its boards and the other workspaces under headings", async () => {
    renderPalette();
    await openWithTrigger();
    const listbox = screen.getByRole("listbox");
    const destinations = within(listbox).getByRole("group", { name: "In this workspace" });
    expect(within(destinations).getByRole("option", { name: "Dashboard" })).toBeInTheDocument();
    expect(within(destinations).getByRole("option", { name: "My sessions" })).toBeInTheDocument();
    const boards = await within(listbox).findByRole("group", { name: "Boards" });
    expect(within(boards).getByRole("option", { name: "Plataforma Cauce" })).toBeInTheDocument();
    expect(within(boards).getByRole("option", { name: /Señuelo/ })).toHaveTextContent("frozen");
    const others = await within(listbox).findByRole("group", { name: "Other workspaces" });
    expect(within(others).getByRole("option", { name: "Laboratorio Interno" })).toBeInTheDocument();
    expect(within(others).queryByRole("option", { name: "Acme Platform" })).not.toBeInTheDocument();
  });

  it("filters as you type, ignoring case and accents", async () => {
    renderPalette();
    const { user, input } = await openWithTrigger();
    await screen.findByRole("option", { name: "Plataforma Cauce" });
    await user.type(input, "SENUELO");
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(screen.getByRole("option", { name: "Señuelo, frozen" })).toBeInTheDocument();
  });

  it("moves through results with the arrow keys and opens the active one with Enter", async () => {
    renderPalette();
    const { user, input } = await openWithTrigger();
    await screen.findByRole("option", { name: "Laboratorio Interno" });
    await user.type(input, "la");
    expect(options()).toEqual(["Plataforma Cauce", "Laboratorio Interno"]);
    const [first, second] = screen.getAllByRole("option");
    expect(input).toHaveAttribute("aria-activedescendant", first!.id);
    expect(first).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowDown}");
    expect(input).toHaveAttribute("aria-activedescendant", second!.id);
    await user.keyboard("{ArrowDown}");
    expect(input).toHaveAttribute("aria-activedescendant", first!.id);
    await user.keyboard("{ArrowUp}{Enter}");
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/lab"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("opens a board under its address", async () => {
    renderPalette();
    const { user, input } = await openWithTrigger();
    await screen.findByRole("option", { name: "Plataforma Cauce" });
    await user.type(input, "cauce{Enter}");
    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent("/acme/boards/plataforma-cauce"),
    );
  });

  it("goes to the workspace's decisions in the resolution center", async () => {
    renderPalette();
    const { user, input } = await openWithTrigger();
    await user.type(input, "resolution");
    await user.click(screen.getByRole("option", { name: "Resolution center" }));
    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent("/-/resolution-center?scope=acme"),
    );
  });

  it("keeps a workspace on this origin even when its stored address starts with a backslash", async () => {
    server.use(
      http.get("/api/workspaces", () =>
        HttpResponse.json([{ ...WORKSPACE, id: "w-legacy", slug: "\\example.invalid", name: "Legacy" }]),
      ),
    );
    renderPalette();
    const { user, input } = await openWithTrigger();
    await screen.findByRole("option", { name: "Legacy" });
    await user.type(input, "legacy{Enter}");
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/%5Cexample.invalid"));
  });

  it("says when nothing matches", async () => {
    renderPalette();
    const { user, input } = await openWithTrigger();
    await screen.findByRole("option", { name: "Plataforma Cauce" });
    await user.type(input, "zzz");
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(screen.getByText("Nothing matches “zzz”.")).toBeInTheDocument();
    expect(input).not.toHaveAttribute("aria-activedescendant");
  });

  it("clears the query on the first Escape and closes on the next", async () => {
    renderPalette();
    const { user, input } = await openWithTrigger();
    await user.type(input, "notes");
    await user.keyboard("{Escape}");
    expect(input).toHaveValue("");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("announces the result count once typing pauses, not on every key", async () => {
    renderPalette();
    const { user, input } = await openWithTrigger();
    await screen.findByRole("option", { name: "Plataforma Cauce" });
    const status = screen.getByRole("status");
    await user.type(input, "cauce");
    expect(status).toHaveTextContent("");
    await waitFor(() => expect(status).toHaveTextContent("1 result"), { timeout: 2500 });
  });

  it("closes with Escape and gives focus back to the trigger", async () => {
    renderPalette();
    const { user } = await openWithTrigger();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Search or go to…" })).toHaveFocus();
  });

  it("opens with Ctrl K off Apple platforms, even from a text field, closes with it again, and leaves Cmd K alone", async () => {
    const user = userEvent.setup();
    renderPalette();
    await user.click(screen.getByRole("textbox", { name: "Draft" }));
    await user.keyboard("{Meta>}k{/Meta}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.keyboard("{Control>}k{/Control}");
    const input = await screen.findByRole("combobox");
    await waitFor(() => expect(input).toHaveFocus());
    await user.keyboard("{Control>}k{/Control}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("textbox", { name: "Draft" })).toHaveFocus();
  });

  // Ctrl+K in a macOS text field deletes to the end of the line: the palette must not take it.
  it("opens with Cmd K on Apple platforms and leaves Ctrl K to the text field", async () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    const user = userEvent.setup();
    renderPalette();
    await user.click(screen.getByRole("textbox", { name: "Draft" }));
    await user.keyboard("{Control>}k{/Control}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.keyboard("{Meta>}k{/Meta}");
    expect(await screen.findByRole("combobox")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Search or go to…" })).toHaveAttribute("aria-keyshortcuts", "Meta+K");
    vi.restoreAllMocks();
  });

  it("answers only the exact chord: not with Shift, Alt or both modifiers, not while composing, not on key repeat", () => {
    renderPalette();
    const chords: KeyboardEventInit[] = [
      { key: "k", ctrlKey: true, shiftKey: true },
      { key: "k", metaKey: true, altKey: true },
      { key: "k", metaKey: true, ctrlKey: true },
      { key: "k", ctrlKey: true, isComposing: true },
      { key: "k", ctrlKey: true, repeat: true },
      { key: "k" },
    ];
    for (const chord of chords) {
      document.dispatchEvent(new KeyboardEvent("keydown", { ...chord, bubbles: true, cancelable: true }));
    }
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("leaves the shortcut to a field that already handled it", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <GoToProvider workspace="acme">
        <input aria-label="Claims Mod-K" onKeyDown={(event) => { if (event.key === "k") event.preventDefault(); }} />
      </GoToProvider>,
    );
    await user.click(screen.getByRole("textbox", { name: "Claims Mod-K" }));
    await user.keyboard("{Control>}k{/Control}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("names the problem and the way out when boards cannot load", async () => {
    server.use(http.get("/api/workspaces/acme/boards", () => HttpResponse.json({ detail: "boom" }, { status: 500 })));
    renderPalette();
    await openWithTrigger();
    expect(await screen.findByText("Boards could not load. Close and reopen to try again.")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Dashboard" })).toBeInTheDocument();
  });
});
