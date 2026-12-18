// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { renderWithProviders } from "@/test/test-utils";
import { gsap } from "gsap";
import { Inbox } from "lucide-react";
import { EmptyState } from "../EmptyState";

function renderEmptyState() {
  return render(
    <EmptyState
      icon={Inbox}
      title="Nothing here"
      description="Create your first item"
      action={<button type="button">Create</button>}
    />,
  );
}

// One sentence and one way out (comp 09-estados): a heading, the sentence
// and the action, left-aligned, with no icon tile and nothing that moves.
describe("EmptyState", () => {
  afterEach(() => {
    cleanup();
    gsap.globalTimeline.clear();
  });

  it("renders title, description and action", () => {
    renderEmptyState();
    expect(screen.getByRole("heading", { name: "Nothing here" })).toBeInTheDocument();
    expect(screen.getByText("Create your first item")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create" })).toBeInTheDocument();
  });

  it("draws no icon tile and no box around itself", () => {
    const { container } = renderEmptyState();
    const root = container.firstElementChild as HTMLElement;

    expect(screen.queryByTestId("empty-state-icon-chip")).toBeNull();
    expect(container.querySelector("svg")).toBeNull();
    expect(root.className).not.toMatch(/\b(border|shadow|bg-)/);
  });

  it("moves nothing on its own: no entrance and no float", () => {
    renderEmptyState();
    expect(gsap.getTweensOf(screen.getByText("Nothing here"))).toHaveLength(0);
    expect(gsap.getTweensOf(screen.getByText("Create your first item"))).toHaveLength(0);
    expect(screen.getByText("Nothing here")).toBeVisible();
  });

  it("still works without an icon or an action", () => {
    render(<EmptyState title="No results" description="Try another filter." />);
    expect(screen.getByRole("heading", { name: "No results" })).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

// Comp 09 is the one shape for empty, error and no-access states: a heading,
// one sentence, one primary action and an optional quieter secondary.
describe("EmptyState — the comp 09 shape", () => {
  afterEach(cleanup);

  it("puts the primary action first and the optional secondary after it", () => {
    render(
      <EmptyState
        title="This board has no columns yet"
        description="Columns are the stages of the work."
        action={<button type="button">Create the first column</button>}
        secondaryAction={<button type="button">Use To do, Doing and Done</button>}
      />,
    );
    const primary = screen.getByRole("button", { name: "Create the first column" });
    const secondary = screen.getByRole("button", { name: "Use To do, Doing and Done" });

    expect(primary.compareDocumentPosition(secondary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(primary.parentElement).toBe(secondary.parentElement);
  });

  it("takes the heading level the page outline needs", () => {
    render(<EmptyState headingLevel={3} title="No cards in To do" description="Add one to start." />);
    expect(screen.getByRole("heading", { level: 3, name: "No cards in To do" })).toBeInTheDocument();
  });

  it("announces an error and offers Retry as its primary action", () => {
    const onRetry = vi.fn();
    renderWithProviders(
      <EmptyState
        variant="error"
        title="We could not load the board"
        description="Check the connection and try again. Nothing saved is lost."
        onRetry={onRetry}
        secondaryAction={<a href="/boards">Back to boards</a>}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("We could not load the board");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "Back to boards" })).toBeInTheDocument();
  });

  it("holds Retry while the retry is running", () => {
    renderWithProviders(
      <EmptyState variant="error" title="Failed" description="Try again." onRetry={() => {}} retrying />,
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeDisabled();
  });

  it("keeps a caller's own primary action over the built-in Retry", () => {
    renderWithProviders(
      <EmptyState
        variant="error"
        title="Failed"
        description="Try again."
        onRetry={() => {}}
        action={<button type="button">Reload the page</button>}
      />,
    );
    expect(screen.getByRole("button", { name: "Reload the page" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("does not announce an ordinary empty state", () => {
    render(<EmptyState title="No notes" description="Write the first one." />);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
