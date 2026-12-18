// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n/config";
import { http, HttpResponse, server } from "@/test/msw-server";
import {
  renderWithProviders,
  screen,
  stubReducedMotion,
  userEvent,
  waitFor,
  within,
} from "@/test/test-utils";
import { OnboardingChecklist } from "../OnboardingChecklist";

// A workspace already in use gets the setup guide as one line: how many steps
// are resolved, the missing ones as controls that open the same step dialog
// (with its mini-form), the agent connection, the full guide on demand, and
// the same persistent dismissal the full guide uses.

const SLUG = "acme";
const DISMISS_KEY = `valaris:onboardingChecklist:dismissed:${SLUG}`;
const SKIPPED_KEY = `valaris:onboardingChecklist:skippedSteps:${SLUG}`;

const board = {
  id: "b1",
  slug: "alpha",
  name: "Alpha",
  description: "",
  tags: [],
  workspace_id: "ws-1",
  has_definition: true,
  created_at: "2026-07-31T00:00:00Z",
  updated_at: "2026-07-31T00:00:00Z",
};
const members = [
  { id: "m1", user_id: "u1", email: "owner@acme.dev", role: "owner", created_at: "2026-07-31T00:00:00Z" },
  { id: "m2", user_id: "u2", email: "mate@acme.dev", role: "member", created_at: "2026-07-31T00:00:00Z" },
];

function installWorkspace({ channelCount = 0, repos = [] as unknown[] } = {}) {
  server.use(
    http.get(`/api/workspaces/${SLUG}/summary`, () =>
      HttpResponse.json({
        board_count: 1,
        card_count: 4,
        note_count: 2,
        channel_count: channelCount,
        recent_activity: [],
      }),
    ),
    http.get(`/api/workspaces/${SLUG}/boards`, () => HttpResponse.json([board])),
    http.get(`/api/workspaces/${SLUG}/members`, () => HttpResponse.json(members)),
    http.get(`/api/workspaces/${SLUG}/resources`, () => HttpResponse.json([])),
    http.get(`/api/workspaces/${SLUG}/boards/:boardId/definitions`, () =>
      HttpResponse.json({
        id: "def-1",
        board_id: "b1",
        scope: "board",
        content: { objectives: [{ text: "Ship it", priority: null }] },
        created_at: "2026-07-31T00:00:00Z",
        updated_at: "2026-07-31T00:00:00Z",
      }),
    ),
    http.get(`/api/workspaces/${SLUG}/boards/:boardId/git-repos`, () => HttpResponse.json(repos)),
  );
}

beforeEach(async () => {
  window.localStorage.clear();
  stubReducedMotion(true);
  await i18n.changeLanguage("en");
});

afterEach(async () => {
  stubReducedMotion(false);
  await i18n.changeLanguage("en");
});

function renderLine(onConnectAgent = vi.fn()) {
  const view = renderWithProviders(
    <OnboardingChecklist slug={SLUG} compact onConnectAgent={onConnectAgent} />,
  );
  return { ...view, onConnectAgent };
}

async function setupLine() {
  return screen.findByTestId("workspace-setup-line");
}

describe("OnboardingChecklist as one line for a workspace in use", () => {
  it("states how many steps are resolved and names each missing one as a control", async () => {
    installWorkspace();
    renderLine();

    const line = await setupLine();
    expect(line).toHaveTextContent("Workspace setup: 4 of 6 done.");
    expect(within(line).getByRole("button", { name: "add a channel" })).toBeInTheDocument();
    expect(within(line).getByRole("button", { name: "connect Git" })).toBeInTheDocument();
    expect(within(line).queryByRole("button", { name: "create a board" })).not.toBeInTheDocument();
    expect(document.querySelector("[data-onboarding-step]")).toBeNull();
  });

  // The lead's phone pass: under 768px the line is one line, the count, "See the steps" and
  // its dismissal. What is missing shows from 768px and stays in the line's accessible text
  // on a phone, as words (its controls are one tap away in the steps). jsdom applies no
  // media queries, so each width's part is told apart by its markers and classes.
  it("on a phone is one line: the count, the way to the steps and its dismissal", async () => {
    installWorkspace();
    renderLine();

    const line = await setupLine();
    const phone = [...line.querySelectorAll<HTMLElement>("[data-width='phone']")];
    const wide = [...line.querySelectorAll<HTMLElement>("[data-width='wide']")];
    for (const element of phone) expect(element.className).toContain("md:hidden");
    for (const element of wide) {
      expect(element.className).toMatch(/(^|\s)hidden(\s|$)/);
      expect(element.className).toMatch(/md:(inline|inline-flex|contents)/);
    }

    const shownOnPhone = phone.filter((element) => !element.className.includes("sr-only"));
    expect(shownOnPhone.map((element) => element.textContent)).toEqual(["Setup: 4 of 6 done", "See the steps"]);
    expect(within(line).getByRole("button", { name: "See the steps" }).dataset.width).toBe("phone");

    // The missing steps are controls only where they show; on a phone they are words.
    for (const name of ["add a channel", "connect Git"]) {
      expect(within(line).getByRole("button", { name }).closest("[data-width='wide']")).not.toBeNull();
    }
    const spoken = phone.find((element) => element.className.includes("sr-only"))!;
    expect(spoken).toHaveTextContent("Still to do: add a channel and connect Git");
    expect(spoken.querySelector("button")).toBeNull();
  });

  it("on a phone opens the full steps from 'See the steps'", async () => {
    installWorkspace();
    const user = userEvent.setup();
    renderLine();

    await user.click(within(await setupLine()).getByRole("button", { name: "See the steps" }));

    await waitFor(() => expect(document.querySelector("[data-onboarding-step]")).not.toBeNull());
  });

  it("opens the same step dialog, with its mini-form, from a missing step", async () => {
    installWorkspace();
    const user = userEvent.setup();
    renderLine();

    await user.click(within(await setupLine()).getByRole("button", { name: "add a channel" }));

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAttribute("data-onboarding-modal-step", "channels");
    expect(within(dialog).getByDisplayValue("general")).toBeInTheDocument();
  });

  it("counts skipped steps as resolved and stops listing them", async () => {
    window.localStorage.setItem(SKIPPED_KEY, JSON.stringify(["repos"]));
    installWorkspace();
    renderLine();

    const line = await setupLine();
    expect(line).toHaveTextContent("Workspace setup: 5 of 6 done.");
    expect(within(line).queryByRole("button", { name: "connect Git" })).not.toBeInTheDocument();
  });

  it("keeps a skipped step one click away: it opens the same dialog, which offers to revisit it", async () => {
    window.localStorage.setItem(SKIPPED_KEY, JSON.stringify(["repos"]));
    installWorkspace();
    const user = userEvent.setup();
    renderLine();

    await user.click(within(await setupLine()).getByRole("button", { name: "revisit Git" }));

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAttribute("data-onboarding-modal-step", "repos");
    expect(within(dialog).getByRole("button", { name: "Revisit" })).toBeInTheDocument();
  });

  it("lists nothing as missing once every step is resolved", async () => {
    installWorkspace({ channelCount: 1, repos: [{ id: "r1" }] });
    renderLine();

    const line = await setupLine();
    expect(line).toHaveTextContent("Workspace setup: 6 of 6 done.");
    expect(within(line).queryByText(/still to do/i)).not.toBeInTheDocument();
  });

  it("offers the agent connection from the line", async () => {
    installWorkspace();
    const user = userEvent.setup();
    const { onConnectAgent } = renderLine();

    await user.click(within(await setupLine()).getByRole("button", { name: "Connect your agent" }));

    expect(onConnectAgent).toHaveBeenCalledTimes(1);
  });

  it("opens the full guide from the line and returns to one line", async () => {
    installWorkspace();
    const user = userEvent.setup();
    renderLine();

    // Controls inside the sentence stay inline, 24px tall to a finger; the phone's lone
    // "See the steps" is a full 44px target (ENCARGO 29.6).
    for (const control of within(await setupLine()).getAllByRole("button").filter((button) => !button.getAttribute("aria-label"))) {
      expect(control.className).toMatch(/pointer-coarse:(py-\[3px\]|min-h-\[44px\])/);
    }
    await user.click(within(await setupLine()).getByRole("button", { name: "Show all steps" }));

    await waitFor(() => expect(document.querySelector("[data-onboarding-step]")).not.toBeNull());
    expect(screen.getByText("Make this workspace yours")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Show as one line" }));
    expect(await setupLine()).toBeInTheDocument();
    expect(document.querySelector("[data-onboarding-step]")).toBeNull();
  });

  it("dismisses persistently with the same flag the full guide uses", async () => {
    installWorkspace();
    const user = userEvent.setup();
    const { unmount } = renderLine();

    await user.click(within(await setupLine()).getByRole("button", { name: "Dismiss the setup guide" }));

    await waitFor(() => expect(screen.queryByTestId("workspace-setup-line")).not.toBeInTheDocument());
    expect(window.localStorage.getItem(DISMISS_KEY)).toBe("1");
    unmount();
    renderLine();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByTestId("workspace-setup-line")).not.toBeInTheDocument();
  });

  it("writes the line natively in Spanish", async () => {
    await i18n.changeLanguage("es");
    installWorkspace();
    renderLine();

    const line = await setupLine();
    expect(line).toHaveTextContent("Configuración del espacio: 4 de 6 listos.");
    expect(line).toHaveTextContent("Faltan agregar un canal y conectar Git");
    expect(line).not.toHaveTextContent("revisar");
    expect(within(line).getByRole("button", { name: "Conecta tu agente" })).toBeInTheDocument();
  });
});
