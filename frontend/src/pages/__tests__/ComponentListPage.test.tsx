// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { Route, Routes } from "react-router-dom";
import {
  renderWithProviders,
  screen,
  stubReducedMotion,
  userEvent,
  within,
} from "@/test/test-utils";

// The reading-page specimen mounts the rich-text renderer; prosemirror-view
// probes DOM geometry APIs jsdom doesn't implement.
beforeAll(() => {
  const rect = {
    top: 0, right: 0, bottom: 0, left: 0, width: 0, height: 0, x: 0, y: 0,
    toJSON: () => ({}),
  } as DOMRect;
  Range.prototype.getBoundingClientRect = () => rect;
  Range.prototype.getClientRects = () =>
    ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  document.elementFromPoint = () => null;
});

let mockIsAdmin = true;
let mockIsLoading = false;

vi.mock("@/hooks/useWorkspaceAdmin", () => ({
  useWorkspaceAdmin: () => ({
    isAdmin: mockIsAdmin,
    role: mockIsAdmin ? "admin" : "member",
    isLoading: mockIsLoading,
    isError: false,
  }),
}));

import { ComponentListPage } from "../ComponentListPage";
import { PLACEHOLDER_COMPONENTS } from "../component-list/components/placeholders";

const SLUG = "test-workspace";

function renderPage() {
  return renderWithProviders(
    <Routes>
      <Route path="/:slug/component-list" element={<ComponentListPage />} />
    </Routes>,
    { routerProps: { initialEntries: [`/${SLUG}/component-list`] } },
  );
}

// The reading-page specimen mounts the rich-text editor in an effect; waiting for
// it keeps that late mount inside the test instead of leaking past it.
async function renderAdminPage() {
  const rendered = renderPage();
  await screen.findByRole("heading", { level: 2, name: "What the reader sees first" });
  return rendered;
}

beforeEach(() => {
  mockIsAdmin = true;
  mockIsLoading = false;
});

describe("ComponentListPage", () => {
  it("renders the admin fallback when the caller is not a workspace admin", () => {
    mockIsAdmin = false;
    renderPage();

    expect(
      screen.getByRole("heading", { level: 2, name: "Admin access required" }),
    ).toBeInTheDocument();
    const backLink = screen.getByRole("link", { name: /Back to boards/ });
    expect(backLink).toHaveAttribute("href", `/${SLUG}/boards`);
  });

  it("renders a loading skeleton while the admin check is pending", () => {
    mockIsLoading = true;
    const { container } = renderPage();

    // No page heading yet; no fallback heading; just skeleton elements.
    expect(
      screen.queryByRole("heading", { level: 1, name: "Component List" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { level: 2, name: "Admin access required" }),
    ).not.toBeInTheDocument();
    // Skeletons are still placeholders hidden from assistive technology; assert at least one exists.
    expect(container.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThan(0);
  });

  it("renders all 12 ShowcaseCards for an admin caller", async () => {
    await renderAdminPage();

    expect(
      screen.getByRole("heading", { level: 1, name: "Component List" }),
    ).toBeInTheDocument();

    // One h2 per placeholder component.
    const headings = PLACEHOLDER_COMPONENTS.map((c) =>
      screen.getByRole("heading", { level: 2, name: c.name }),
    );
    expect(headings).toHaveLength(12);
    // Long CamelCase names and the status badge must wrap at 390px instead of overflowing.
    for (const heading of headings) {
      expect(heading.parentElement?.parentElement).toHaveClass("flex-wrap");
      expect(heading).toHaveClass("[overflow-wrap:anywhere]");
    }

    // Spot-check two specific names the plan calls out.
    expect(
      screen.getByRole("heading", { level: 2, name: "PipelineTickSimulator" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "SlugIdentityRoundTrip" }),
    ).toBeInTheDocument();
  });

  it("shows the page's status once, as a badge, with no eyebrow above the title", async () => {
    await renderAdminPage();

    expect(screen.getAllByText("Internal / Experimental")).toHaveLength(1);
  });

  describe("signal primitives", () => {
    afterEach(() => stubReducedMotion(false));

    function signalSection() {
      return screen.getByRole("region", { name: "Signal primitives" });
    }

    it("presents the signal primitives in their own section with a theme switch", async () => {
      await renderAdminPage();

      const section = signalSection();
      expect(
        within(section).getByRole("heading", { level: 2, name: "Signal primitives" }),
      ).toBeInTheDocument();
      expect(
        within(section).getByRole("button", { name: /^Theme: (System|Light|Dark)$/ }),
      ).toBeInTheDocument();
    });

    it("shows every lamp next to its word", async () => {
      await renderAdminPage();

      const kinds = [...signalSection().querySelectorAll("[data-status]")].map((label) =>
        label.getAttribute("data-status"),
      );
      expect(new Set(kinds)).toEqual(
        new Set(["live", "waiting", "failure", "overdue", "review", "idle", "done"]),
      );
      expect(within(signalSection()).getAllByText("Waiting on you").length).toBeGreaterThan(0);
    });

    it("shows a lit status sentence and its quiet form", async () => {
      await renderAdminPage();

      const sentence = within(signalSection()).getByRole("navigation", {
        name: "What needs attention",
      });
      expect(
        within(sentence).getByRole("link", { name: "2 decisions waiting on you" }),
      ).toBeInTheDocument();
      expect(within(signalSection()).getByText("Nothing needs you right now.")).toBeInTheDocument();
    });

    it("shows a section heading with a count and its breakdown", async () => {
      await renderAdminPage();

      const specimen = within(signalSection()).getByRole("region", { name: "Section heading" });
      expect(within(specimen).getByRole("heading", { level: 4, name: "To answer" })).toBeInTheDocument();
      expect(within(specimen).getByText("2 decisions, 3 approvals")).toBeInTheDocument();
    });

    it("sets a column of mixed figures, decimals and currency in the interface face", async () => {
      await renderAdminPage();

      const figures = within(signalSection()).getByRole("list", { name: "Figures" });
      const faces = within(figures)
        .getAllByRole("listitem")
        .map((row) => row.querySelector("[data-figure-face]")?.getAttribute("data-figure-face"));
      expect(faces).toEqual(["data", "ui", "ui", "ui", "ui", "ui", "data", "data"]);
      expect(within(figures).getByText("$0.71")).toHaveAttribute("data-figure-face", "ui");
      expect(within(figures).getByText("$0.1169")).toHaveAttribute("data-figure-face", "ui");
      expect(within(figures).getByText("2124")).toHaveAttribute("data-figure-face", "data");
    });

    it("links to a section heading that takes focus when the link is followed", async () => {
      await renderAdminPage();

      const skip = within(signalSection()).getByRole("link", { name: "Skip to the recency track" });
      const target = document.getElementById(skip.getAttribute("href")?.slice(1) ?? "");
      expect(target).toHaveAccessibleName("Recency track");
      expect(target).toHaveAttribute("tabindex", "-1");
    });

    it("draws recency tracks under their scale, one row per age, plus an empty one", async () => {
      await renderAdminPage();

      const rows = within(
        within(signalSection()).getByRole("list", { name: "Recency track" }),
      ).getAllByRole("listitem");
      expect(rows.length).toBeGreaterThanOrEqual(5);
      expect(signalSection().querySelectorAll("[data-recency-dot]")).toHaveLength(rows.length - 1);
      expect(signalSection().querySelectorAll("[data-recency-mark]")).toHaveLength(5);
    });

    it("sets a specimen note on the reading page with facts in the margin", async () => {
      await renderAdminPage();

      const paper = within(signalSection()).getByRole("article");
      expect(paper.querySelector(".signal-prose")).not.toBeNull();
      expect(
        within(signalSection()).getByRole("complementary", { name: "About this note" }),
      ).toBeInTheDocument();
      expect(
        await within(paper).findByRole("heading", { level: 2, name: "What the reader sees first" }),
      ).toBeInTheDocument();
      // Nested bullets, nested numbers and a task list, so markers can be checked at every level.
      expect(paper.querySelector(".signal-prose ul ul")).toHaveTextContent("Nested items step down to a hollow bullet.");
      expect(paper.querySelector(".signal-prose ol ol")).toHaveTextContent("Nested steps count in letters.");
      expect(paper.querySelectorAll('.signal-prose ul[data-type="taskList"] input[type="checkbox"]')).toHaveLength(2);
    });

    it("plays the arrival on request, as a highlight under reduced motion", async () => {
      stubReducedMotion(true);
      const user = userEvent.setup();
      await renderAdminPage();

      await user.click(within(signalSection()).getByRole("button", { name: "Play the arrival" }));

      expect(signalSection().querySelector('[data-plane-arrival="highlight"]')).not.toBeNull();
    });
  });

  it("renders a TOC with 12 anchor links pointing at each section id", async () => {
    await renderAdminPage();

    const toc = screen.getByRole("navigation", {
      name: /component list table of contents/i,
    });
    const links = toc.querySelectorAll("a[href^='#']");
    expect(links).toHaveLength(12);

    for (const component of PLACEHOLDER_COMPONENTS) {
      expect(toc.querySelector(`a[href="#${component.id}"]`)).not.toBeNull();
    }
  });
});
