// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, userEvent, waitFor } from "@/test/test-utils";

// The "How skills work" guide sits between the page header and the list. Its
// header button is there for every role and is the only way back to a guide
// someone dismissed.
const adminState = { current: { role: "admin" as string | null } };
vi.mock("@/hooks/useWorkspaceAdmin", () => ({
  useWorkspaceAdmin: () => ({
    role: adminState.current.role,
    isAdmin: adminState.current.role === "admin",
    isLoading: false,
    isError: false,
  }),
}));

import {
  SLUG,
  findSection,
  renderLibrary,
  stubLibrary,
} from "./skills-library-harness";

const GUIDE_STATE_KEY = "valaris:skillsGuide:state:" + SLUG;
const GUIDE = { name: "How skills work" };

function guideButton() {
  return screen.getByRole("button", GUIDE);
}

// While the guide shows, its own row expands and collapses it; the header
// button exists only to bring back a guide someone hid.
function guideToggle() {
  return screen.getByRole("button", { name: "Collapse or expand the guide" });
}

beforeEach(() => {
  adminState.current.role = "admin";
  // The guide state is per workspace and outlives a render.
  window.localStorage.removeItem(GUIDE_STATE_KEY);
  // jsdom has no layout and no scrollIntoView; the guide scrolls itself into
  // view when it comes back from dismissed.
  Element.prototype.scrollIntoView = vi.fn();
});

describe("SkillsLibrary guide", () => {
  it("shows the guide between the page header and the list", async () => {
    stubLibrary();
    renderLibrary();
    await findSection("workspace");

    const pageTitle = screen.getByRole("heading", { name: "Skills", level: 1 });
    const guide = screen.getByRole("region", GUIDE);
    const list = screen.getByRole("group", {
      name: "Skills, catalog entries and sources",
    });

    expect(
      pageTitle.compareDocumentPosition(guide) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      guide.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  // Collapsed, the guide is a one-row summary; expanded, it shows its tracks.
  function expectGuideCollapsed() {
    expect(screen.getByRole("region", GUIDE)).toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  }
  function expectGuideExpanded() {
    expect(screen.getAllByRole("tab").length).toBeGreaterThan(0);
  }

  it("starts collapsed on a first visit to a workspace that has skills, and its toggle's first click expands it", async () => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary();
    // Never expanded on the way there, not even while the list loads.
    expectGuideCollapsed();
    await findSection("workspace");
    expectGuideCollapsed();

    await user.click(guideToggle());
    expectGuideExpanded();

    await user.click(guideToggle());
    expectGuideCollapsed();
  });

  it("names How skills work once: the guide's own row while it shows, the header button only once it is hidden", async () => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary();
    await findSection("workspace");

    expect(screen.getByRole("region", GUIDE)).toBeInTheDocument();
    expect(screen.queryByRole("button", GUIDE)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Hide the guide" }));

    // The guide plays its exit before it leaves the document.
    await waitFor(() => expect(screen.queryByRole("region", GUIDE)).not.toBeInTheDocument());
    expect(guideButton()).toBeInTheDocument();
  });

  it("starts expanded on a first visit to a workspace with no skills", async () => {
    stubLibrary({ skills: [] });
    renderLibrary();

    await screen.findByText("No skills yet");

    expectGuideExpanded();
    // A default is not a choice: nothing is stored until the person acts.
    expect(window.localStorage.getItem(GUIDE_STATE_KEY)).toBeNull();
  });

  it("keeps a guide someone collapsed collapsed on a workspace with no skills", async () => {
    window.localStorage.setItem(GUIDE_STATE_KEY, "collapsed");
    stubLibrary({ skills: [] });
    renderLibrary();

    await screen.findByText("No skills yet");

    expectGuideCollapsed();
  });

  it("keeps a guide someone expanded expanded on a workspace that has skills", async () => {
    stubLibrary();
    const user = userEvent.setup();
    const firstVisit = renderLibrary();
    await findSection("workspace");
    await user.click(guideToggle());
    expectGuideExpanded();
    firstVisit.unmount();

    renderLibrary();
    await findSection("workspace");

    expectGuideExpanded();
  });

  it("keeps the header button when the guide was dismissed, and brings it back open", async () => {
    window.localStorage.setItem(GUIDE_STATE_KEY, "dismissed");
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary();
    await findSection("workspace");
    expect(screen.queryByRole("region", GUIDE)).not.toBeInTheDocument();

    await user.click(guideButton());

    expect(await screen.findByRole("region", GUIDE)).toBeInTheDocument();
    expect(screen.getAllByRole("tab").length).toBeGreaterThan(0);
  });

  it("offers the guide and its way back to someone who can only read", async () => {
    adminState.current.role = "viewer";
    window.localStorage.setItem(GUIDE_STATE_KEY, "dismissed");
    stubLibrary();
    renderLibrary();
    await findSection("workspace");

    expect(guideButton()).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "New skill" }),
    ).not.toBeInTheDocument();
  });

  it("shows the guide above the empty state of a workspace with no skills", async () => {
    stubLibrary({ skills: [] });
    renderLibrary();

    const emptyTitle = await screen.findByText("No skills yet");
    const guide = screen.getByRole("region", GUIDE);

    expect(
      guide.compareDocumentPosition(emptyTitle) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
