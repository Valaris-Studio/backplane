// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders, screen, userEvent, waitFor, within } from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";
import i18n from "@/i18n/config";

vi.mock("@/hooks/use-websocket", () => ({
  useWebSocket: () => ({ status: "connected", subscribe: () => () => {} }),
  useWebSocketEvent: () => {},
}));

import { GlobalBar } from "../GlobalBar";

function serveModes(companionEnabled: boolean) {
  server.use(
    http.get("/api/auth/modes", () =>
      HttpResponse.json({
        oidc_enabled: false,
        password_enabled: true,
        dev_mode: false,
        login_path: "/login",
        logout_path: "/logout",
        companion_enabled: companionEnabled,
      }),
    ),
  );
}

beforeEach(() => {
  server.use(
    http.get("/api/me", () =>
      HttpResponse.json({
        id: "ada",
        name: "Ada Lovelace",
        email: "ada@example.test",
        avatar_url: null,
        decision_requests_available: true,
      }),
    ),
    http.get("/api/me/resolution-center/question-count", () =>
      HttpResponse.json({ count: 2 }),
    ),
  );
  serveModes(true);
});

afterEach(async () => {
  await i18n.changeLanguage("en");
  document.title = "";
});

function renderAt(pathname = "/") {
  return renderWithProviders(<GlobalBar />, {
    routerProps: { initialEntries: [pathname] },
  });
}

describe("GlobalBar", () => {
  it("is the page banner, with the brand mark leading home", () => {
    renderAt();
    const banner = screen.getByRole("banner", { name: "Backplane" });
    const home = within(banner).getByRole("link", { name: "Backplane" });
    expect(home).toHaveAttribute("href", "/");
  });

  it("links to the resolution center across every workspace and carries the pending count", async () => {
    renderAt();
    const center = screen.getByRole("link", { name: /Resolution center/ });
    expect(center).toHaveAttribute("href", "/-/resolution-center");
    await waitFor(() =>
      expect(center).toHaveAccessibleName("Resolution center 2 decisions need your answer"),
    );
  });

  it("offers the person's sessions across workspaces where capture is on", async () => {
    renderAt();
    const sessions = await screen.findByRole("link", { name: "Sessions" });
    expect(sessions).toHaveAttribute("href", "/-/sessions");
  });

  it("leaves sessions out where this Backplane does not accept them", async () => {
    serveModes(false);
    renderAt();
    await screen.findByRole("link", { name: /docs/i });
    await waitFor(() =>
      expect(screen.queryByRole("link", { name: "Sessions" })).not.toBeInTheDocument(),
    );
  });

  it("keeps every control the global header offered: docs, theme, language and account", async () => {
    renderAt();
    expect(screen.getByRole("link", { name: /docs/i })).toHaveAttribute("href", "/documentation");
    expect(screen.getByRole("button", { name: /system/i })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Language" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /account/i })).toBeInTheDocument();
  });

  it("on a public page offers only the brand, Docs, theme and language, and asks the API nothing that needs a session", async () => {
    const authenticatedReads: string[] = [];
    server.events.on("request:start", ({ request }) => {
      authenticatedReads.push(new URL(request.url).pathname);
    });
    renderWithProviders(<GlobalBar publicPage />, { routerProps: { initialEntries: ["/documentation"] } });

    expect(screen.getByRole("link", { name: "Backplane" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: /docs/i })).toHaveAttribute("href", "/documentation");
    expect(screen.getByRole("button", { name: /system/i })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Language" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Resolution center/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Sessions" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /account/i })).not.toBeInTheDocument();

    await new Promise((settle) => setTimeout(settle, 100));
    server.events.removeAllListeners("request:start");
    expect(authenticatedReads).toEqual([]);
  });

  describe("on a phone", () => {
    function phoneWidth(width: number) {
      vi.spyOn(window, "matchMedia").mockImplementation((query: string) => {
        const max = query.match(/^\(max-width: (\d+)px\)$/);
        return {
          matches: max !== null && width <= Number(max[1]),
          media: query,
          onchange: null,
          addEventListener: () => {},
          removeEventListener: () => {},
          addListener: () => {},
          removeListener: () => {},
          dispatchEvent: () => false,
        } as MediaQueryList;
      });
    }

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("keeps docs, theme and language in the bar of a public page, with nothing folded", () => {
      phoneWidth(360);
      renderWithProviders(<GlobalBar publicPage />, { routerProps: { initialEntries: ["/documentation"] } });
      expect(screen.queryByLabelText("More controls")).not.toBeInTheDocument();
      expect(screen.getByRole("link", { name: /docs/i }).closest("details")).toBeNull();
      expect(screen.getByRole("button", { name: /system/i }).closest("details")).toBeNull();
      expect(screen.getByRole("combobox", { name: "Language" }).closest("details")).toBeNull();
    });

    it("keeps the resolution center, language and account in a signed-in bar, folding docs and theme", async () => {
      phoneWidth(360);
      renderAt("/");
      expect(screen.getByRole("link", { name: /Resolution center/ }).closest("details")).toBeNull();
      expect(screen.getByRole("combobox", { name: "Language" }).closest("details")).toBeNull();
      expect((await screen.findByRole("button", { name: /account/i })).closest("details")).toBeNull();
      const more = screen.getByLabelText("More controls").closest("details")!;
      expect(within(more).getByRole("link", { name: /docs/i })).toBeInTheDocument();
      expect(within(more).getByRole("button", { name: /system/i })).toBeInTheDocument();
    });

    it("shows the brand as its mark alone on the narrowest phones, still named and still home", () => {
      phoneWidth(360);
      renderAt("/");
      const home = within(screen.getByRole("banner")).getByRole("link", { name: "Backplane" });
      expect(home).toHaveAttribute("href", "/");
      expect(home).not.toHaveTextContent("Backplane");
    });
  });

  it.each([false, true])("starts with a skip link that takes focus to the page's main region (public page: %s)", async (publicPage) => {
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <GlobalBar publicPage={publicPage} />
        <main>
          <h1>Workspaces</h1>
          <button type="button">First on the page</button>
        </main>
      </>,
      { routerProps: { initialEntries: ["/"] } },
    );
    await user.tab();
    expect(screen.getByRole("link", { name: "Skip to content" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("main")).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "First on the page" })).toHaveFocus();
  });

  it("gives its text links a 44px target under a coarse pointer", () => {
    renderAt();
    expect(screen.getByRole("link", { name: /docs/i }).className).toContain("pointer-coarse:h-[44px]");
  });

  it("names the browser tab after the page it heads", async () => {
    renderAt("/");
    await waitFor(() => expect(document.title).toBe("Workspaces · Backplane"));
  });

  it("names the resolution center tab in the reader's language", async () => {
    await i18n.changeLanguage("es");
    renderAt("/-/resolution-center");
    await waitFor(() => expect(document.title).toBe("Centro de resolución · Backplane"));
  });
});

it("places layout controls in the signed-in banner only", () => {
  const controls = <button>Adjust panels</button>;
  const { rerender } = renderWithProviders(<GlobalBar panelControls={controls} />);
  expect(within(screen.getByRole("banner")).getByText("Adjust panels")).toBeInTheDocument();
  rerender(<GlobalBar panelControls={controls} publicPage />);
  expect(screen.queryByText("Adjust panels")).toBeNull();
});
