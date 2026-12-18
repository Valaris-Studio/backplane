// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Route, Routes } from "react-router-dom";
import i18n from "@/i18n/config";
import { renderWithProviders, screen, userEvent, within } from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";
import { stubMatchMedia } from "@/features/mcp-onboarding/__tests__/wizard-harness";
import { Dashboard } from "../Dashboard";

const SLUG = "acme";

const state = { summaryFails: true, summaryReads: 0 };

function installWorkspaceHandlers() {
  server.use(
    http.get(`/api/workspaces/${SLUG}/summary`, () => {
      state.summaryReads += 1;
      return state.summaryFails
        ? HttpResponse.json({ detail: "Upstream unavailable" }, { status: 503 })
        : HttpResponse.json({ board_count: 1, card_count: 1, note_count: 0, channel_count: 0, recent_activity: [] });
    }),
    http.get(`/api/workspaces/${SLUG}`, () => HttpResponse.json({ id: "ws-1", slug: SLUG, name: "Acme" })),
    http.get(`/api/workspaces/${SLUG}/boards`, () => HttpResponse.json([])),
    http.get(`/api/workspaces/${SLUG}/members`, () => HttpResponse.json([])),
    http.get(`/api/workspaces/${SLUG}/resources`, () => HttpResponse.json([])),
    http.get(`/api/workspaces/${SLUG}/agents/metrics`, () => HttpResponse.json([])),
    http.get(`/api/workspaces/${SLUG}/executions`, () => HttpResponse.json([])),
    http.get("/api/me/api-keys", () => HttpResponse.json([])),
  );
}

function renderDashboard() {
  return renderWithProviders(
    <Routes>
      <Route path="/:slug" element={<Dashboard />} />
    </Routes>,
    { routerProps: { initialEntries: [`/${SLUG}`] } },
  );
}

beforeEach(async () => {
  state.summaryFails = true;
  state.summaryReads = 0;
  window.localStorage.clear();
  window.localStorage.setItem(`valaris:onboardingWelcome:seen:${SLUG}`, "1");
  stubMatchMedia(true);
  installWorkspaceHandlers();
  await i18n.changeLanguage("en");
});

afterEach(async () => {
  stubMatchMedia(false);
  await i18n.changeLanguage("en");
});

// ENCARGO section 28: placeholders shaped like the panel, and after two seconds a sentence
// saying what is loading.
describe("Dashboard — while the panel loads", () => {
  it("shows the panel's shape and then says it is loading the panel", async () => {
    await i18n.changeLanguage("es");
    server.use(http.get(`/api/workspaces/${SLUG}/summary`, () => new Promise<never>(() => {})));
    renderDashboard();

    expect(screen.getByTestId("dashboard-skeleton").closest("[aria-busy='true']")).not.toBeNull();
    expect(screen.queryByText("Cargando el panel…")).not.toBeInTheDocument();
    expect(await screen.findByText("Cargando el panel…", {}, { timeout: 3000 })).toHaveAttribute("role", "status");
  });
});

// Design review finding 8: one shape for empty, error and no-access states (comp 09):
// a heading, one sentence, one primary action, an optional quieter second.
describe("Dashboard — the panel that could not load", () => {
  it("names the failure in comp 09's shape: heading, one sentence, Retry and a way back", async () => {
    renderDashboard();

    const failure = await screen.findByRole("alert", {}, { timeout: 4000 });
    expect(within(failure).getByRole("heading", { level: 2, name: "Could not load this workspace's panel" })).toBeInTheDocument();
    expect(failure).toHaveTextContent("Check your connection and try again. Nothing already saved is lost.");
    expect(within(failure).getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(within(failure).getByRole("link", { name: "Back to your workspaces" })).toHaveAttribute("href", "/");
  });

  it("loads the panel when Retry succeeds", async () => {
    const user = userEvent.setup();
    renderDashboard();

    const failure = await screen.findByRole("alert", {}, { timeout: 4000 });
    state.summaryFails = false;
    await user.click(within(failure).getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("heading", { name: "Boards" })).toBeInTheDocument();
    // Sections inside the loaded panel may raise their own alerts; the panel's is gone.
    expect(screen.queryByRole("heading", { name: "Could not load this workspace's panel" })).not.toBeInTheDocument();
  });

  it("says it in Spanish", async () => {
    await i18n.changeLanguage("es");
    renderDashboard();

    const failure = await screen.findByRole("alert", {}, { timeout: 4000 });
    expect(within(failure).getByRole("heading", { name: "No pudimos cargar el panel de este espacio" })).toBeInTheDocument();
    expect(failure).toHaveTextContent("Revisa la conexión e inténtalo de nuevo. Lo que ya estaba guardado no se pierde.");
    expect(within(failure).getByRole("link", { name: "Volver a tus espacios de trabajo" })).toBeInTheDocument();
  });
});
