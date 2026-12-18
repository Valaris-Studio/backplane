// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import { Route, Routes } from "react-router-dom";
import { renderWithProviders, screen, within } from "@/test/test-utils";
import { server } from "@/test/msw-server";

// Force reduced-motion in tests so gsap and IntersectionObserver code paths
// short-circuit — jsdom doesn't implement IntersectionObserver and gsap-driven
// opacity:0 initial state leaves elements undetectable.
vi.mock("@/hooks/use-reduced-motion", () => ({
  useReducedMotion: () => true,
}));

// Force desktop layout so the sticky TOC sidebar renders inline.
vi.mock("@/hooks/use-media-query", () => ({
  useMediaQuery: () => true,
}));

import {
  DocumentationStandalone,
  DocumentationLanding,
  DocumentationSection,
} from "@/pages/documentation";
import { DOC_GROUPS } from "@/pages/documentation/routes";
import { MAIN_CONTENT_ID } from "@/components/layout/main-content-id";

function renderAt(path: string) {
  return renderWithProviders(
    <Routes>
      <Route path="/documentation" element={<DocumentationStandalone />}>
        <Route index element={<DocumentationLanding />} />
        <Route path=":sectionSlug" element={<DocumentationSection />} />
      </Route>
    </Routes>,
    { routerProps: { initialEntries: [path] } },
  );
}

describe("DocumentationStandalone — slug-independent /documentation route", () => {
  it("renders every top-level group heading on the landing page", () => {
    renderAt("/documentation");

    // The contents repeat each group name as an h2 too; look inside the
    // landing's own group, a region named by its heading.
    for (const group of DOC_GROUPS) {
      const landingGroup = screen.getByRole("region", { name: group.title });
      expect(
        within(landingGroup).getByRole("heading", { level: 2, name: group.title }),
      ).toBeInTheDocument();
    }
  });

  it("builds TOC links against /documentation, not //documentation", () => {
    renderAt("/documentation");

    const toc = screen.getByRole("navigation", {
      name: /documentation sections/i,
    });
    const link = within(toc).getByRole("link", { name: "What Backplane Is" });
    expect(link.getAttribute("href")).toBe(
      "/documentation/what-backplane-is",
    );
  });

  it("renders an authored section at /documentation/:sectionSlug", () => {
    renderAt("/documentation/what-backplane-is");

    expect(
      screen.getByRole("heading", { level: 1, name: "What Backplane Is" }),
    ).toBeInTheDocument();
  });

  it("links the brand header back to the workspaces home", () => {
    renderAt("/documentation");

    const banner = screen.getByRole("banner", { name: "Backplane" });
    const home = within(banner).getByRole("link", { name: /backplane/i });
    expect(home.getAttribute("href")).toBe("/");
  });

  it("names the browser tab after the section and the documentation", () => {
    renderAt("/documentation/what-backplane-is");
    expect(document.title).toBe("What Backplane Is · Documentation · Backplane");
  });

  it("names the browser tab after the documentation on its landing", () => {
    renderAt("/documentation");
    expect(document.title).toBe("Documentation · Backplane");
  });

  it("reads signed out: asks the API for nothing that needs a session", async () => {
    // Watched where every request lands (any method, any client), plus
    // sockets: only the public auth-modes probe may run. Anything else would
    // 401 for a signed-out visitor and the api interceptor would send them to
    // sign in.
    const requested: string[] = [];
    const recordRequest = ({ request }: { request: Request }) => {
      requested.push(`${request.method} ${new URL(request.url).pathname}`);
    };
    server.events.on("request:start", recordRequest);
    const openSocket = vi.fn();
    vi.stubGlobal("WebSocket", openSocket);
    try {
      renderAt("/documentation/what-backplane-is");
      await screen.findByRole("heading", { level: 1, name: "What Backplane Is" });
    } finally {
      server.events.removeListener("request:start", recordRequest);
      vi.unstubAllGlobals();
    }

    expect(requested.filter((request) => request !== "GET /api/auth/modes")).toEqual([]);
    expect(openSocket).not.toHaveBeenCalled();
  });

  it("makes its main region the skip link's target, focusable without becoming a Tab stop", () => {
    renderAt("/documentation/what-backplane-is");

    const main = screen.getByRole("main");
    expect(main).toHaveAttribute("id", MAIN_CONTENT_ID);
    expect(main).toHaveAttribute("tabindex", "-1");
  });

  it("holds the page in a single main landmark", () => {
    renderAt("/documentation/what-backplane-is");
    expect(screen.getAllByRole("main")).toHaveLength(1);
  });

  it("keeps workspace-scoped links when rendered under /:slug/documentation", () => {
    renderWithProviders(
      <Routes>
        <Route
          path="/:slug/documentation"
          element={<DocumentationStandalone />}
        >
          <Route index element={<DocumentationLanding />} />
        </Route>
      </Routes>,
      { routerProps: { initialEntries: ["/test-ws/documentation"] } },
    );

    const toc = screen.getByRole("navigation", {
      name: /documentation sections/i,
    });
    const link = within(toc).getByRole("link", { name: "What Backplane Is" });
    expect(link.getAttribute("href")).toBe(
      "/test-ws/documentation/what-backplane-is",
    );
  });
});
