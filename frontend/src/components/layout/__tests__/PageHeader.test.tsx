// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { PageHeader } from "../PageHeader";

const WIDE_QUERY = "(min-width: 768px)";
const unstubbedMatchMedia = window.matchMedia;

function stubWideScreen(wide: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: query === WIDE_QUERY ? wide : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

afterEach(() => {
  cleanup();
  Object.defineProperty(window, "matchMedia", { writable: true, value: unstubbedMatchMedia });
});

// jsdom performs no layout, so these read the classes that decide wrapping:
// the subtitle and the title wrap at every width (at 390px a one-line subtitle
// was cut off), and the actions drop under the title when they do not fit.
describe("PageHeader", () => {
  it("renders a string description once, as wrapping text that is never clipped", () => {
    const description = "Capture working notes, decisions, and pinned reminders in one place.";
    render(<PageHeader title="Notes" description={description} />);
    const subtitle = screen.getByText(description);

    expect(screen.getAllByText(description)).toHaveLength(1);
    expect(subtitle).toHaveClass("text-pretty", "break-words");
    expect(subtitle.className).not.toMatch(/\b(truncate|whitespace-nowrap|line-clamp-\d|overflow-hidden)\b/);
    expect(subtitle.closest("[data-marquee]")).toBeNull();
  });

  it("still renders a non-string (ReactNode) description verbatim, wrapping", () => {
    render(
      <PageHeader
        title="Board"
        description={<span data-testid="custom-desc">Custom node</span>}
      />,
    );
    expect(screen.getByTestId("custom-desc")).toBeInTheDocument();
    expect(screen.getByTestId("custom-desc").parentElement).toHaveClass("break-words");
  });

  it("wraps a long title in balanced lines", () => {
    render(<PageHeader title="Notas del espacio de trabajo" />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveClass("text-balance", "break-words");
  });

  it("lets the actions drop under the title when the two do not fit on one line", () => {
    const { container } = render(
      <PageHeader title="Approvals" actions={<button type="button">Approve all</button>} />,
    );
    const header = container.querySelector("header") as HTMLElement;
    const actions = screen.getByRole("button", { name: "Approve all" }).parentElement as HTMLElement;

    expect(header).toHaveClass("flex", "flex-wrap");
    expect(header.className).not.toMatch(/\bflex-col\b/);
    expect(actions).toHaveClass("shrink-0");
    expect(header.firstElementChild).toHaveClass("min-w-0", "grow");
  });

  // At 390px a row of actions measured 488px inside a 358px column: without a
  // width cap the wrapper took its one-line width and never wrapped inside.
  it("caps the actions at the header's width so several actions wrap among themselves", () => {
    render(
      <PageHeader
        title="Skills"
        actions={
          <>
            <button type="button">Import</button>
            <button type="button">New skill</button>
          </>
        }
      />,
    );
    const actions = screen.getByRole("button", { name: "New skill" }).parentElement as HTMLElement;

    expect(actions).toHaveClass("flex-wrap", "max-w-full", "min-w-0");
  });

  it("renders the title and actions", () => {
    render(
      <PageHeader
        title="Members"
        actions={<button type="button">Add member</button>}
      />,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Members" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add member" })).toBeInTheDocument();
  });

  it("sets the title in the display face at the title step (28/34), weight 600", () => {
    render(<PageHeader title="Workspace" />);
    expect(screen.getByRole("heading", { name: "Workspace" })).toHaveClass(
      "font-display",
      "font-semibold",
      "text-title",
    );
  });

  // F20 with comp 06: Tab follows the screen at both widths, with no CSS order.
  // From 768px the actions sit on the title's row and come right after the
  // title; a phone reads the state first (title, description, status) and the
  // actions after it. One copy of the actions is rendered, in its place.
  function headerFocusOrder(container: HTMLElement) {
    const header = container.querySelector("header") as HTMLElement;
    return Array.from(header.querySelectorAll("a, button")).map((element) => element.textContent);
  }

  function renderPanelHeader() {
    return render(
      <PageHeader
        title="Panel"
        description={<a href="/guide">Read the guide</a>}
        status={<a href="/totals">12 boards</a>}
        actions={<button type="button">New board</button>}
      />,
    );
  }

  it("from 768px puts the actions right after the title, before the description and status", () => {
    stubWideScreen(true);
    const { container } = renderPanelHeader();

    expect(headerFocusOrder(container)).toEqual(["New board", "Read the guide", "12 boards"]);
  });

  it("on a phone reads the state first and the actions after it, rendering them once", () => {
    stubWideScreen(false);
    const { container } = renderPanelHeader();

    expect(headerFocusOrder(container)).toEqual(["Read the guide", "12 boards", "New board"]);
    expect(screen.getAllByRole("button", { name: "New board" })).toHaveLength(1);
  });

  it("renders the status sentence under the title", () => {
    render(
      <PageHeader title="Workspace" status={<p data-testid="status-sentence">2 decisions</p>} />,
    );
    const title = screen.getByRole("heading", { name: "Workspace" });
    const status = screen.getByTestId("status-sentence");

    expect(title.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("accepts an eyebrow but never renders it", () => {
    render(<PageHeader eyebrow="Section" title="Project Definition" />);
    expect(screen.queryByText("Section")).not.toBeInTheDocument();
  });

  it("draws no box: no border, fill or shadow around the header", () => {
    const { container } = render(<PageHeader title="Plain" />);
    const header = container.querySelector("header") as HTMLElement;
    expect(header.className).not.toMatch(/\b(border|shadow|bg-|rounded)/);
  });

  it("keeps the title a programmatic focus target when asked", () => {
    const titleRef = { current: null as HTMLHeadingElement | null };
    render(<PageHeader title="Focus me" titleRef={titleRef} />);
    expect(titleRef.current).toHaveAttribute("tabindex", "-1");
  });
});

describe("PageHeader — slim variant wraps too", () => {
  it("caps the slim actions at the header's width as well", () => {
    render(
      <PageHeader slim title="Definition" actions={<button type="button">Save definition</button>} />,
    );
    const actions = screen.getByRole("button", { name: "Save definition" }).parentElement as HTMLElement;

    expect(actions).toHaveClass("flex-wrap", "max-w-full", "min-w-0");
  });

  it("wraps a long slim title instead of clipping it", () => {
    render(<PageHeader slim title="Project definition and scope for the pilot" />);
    const title = screen.getByRole("heading", { level: 1 });

    expect(title).toHaveClass("break-words");
    expect(title.className).not.toMatch(/\b(truncate|whitespace-nowrap)\b/);
  });
});
