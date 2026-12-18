// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createRef } from "react";
import { describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { render, screen, within } from "@testing-library/react";
import { Row, RowList, SectionHeading, TotalsLine } from "@/components/signal";

describe("SectionHeading", () => {
  it("renders a real h2 by default, in the display face at the section size", () => {
    render(<SectionHeading title="Boards" />);

    const heading = screen.getByRole("heading", { level: 2, name: "Boards" });
    expect(heading.className).toContain("font-display");
    expect(heading.className).toContain("font-semibold");
    expect(heading.className).toContain("text-section");
  });

  it("renders the heading level the caller asks for", () => {
    render(<SectionHeading title="Runners" as="h3" />);

    expect(screen.getByRole("heading", { level: 3, name: "Runners" })).toBeInTheDocument();
  });

  it("puts the id on the heading so a section can be labelled by it", () => {
    render(
      <section aria-labelledby="boards-heading">
        <SectionHeading title="Boards" id="boards-heading" />
      </section>,
    );

    expect(screen.getByRole("region", { name: "Boards" })).toBeInTheDocument();
  });

  it("makes a heading with an id a focus target for in-page links, outside the Tab order", () => {
    render(<SectionHeading title="My requests" id="my-requests" />);

    const heading = screen.getByRole("heading", { name: "My requests" });
    expect(heading).toHaveAttribute("tabindex", "-1");
    heading.focus();
    expect(heading).toHaveFocus();
    expect(heading).toHaveClass("focus-visible:outline-2", "focus-visible:outline-ring");
    // In Tailwind v4 an outline-none on :focus zeroes the outline style that the focus-visible ring reads.
    expect(heading.className).not.toContain("outline-none");
  });

  it("leaves a heading without an id out of focus entirely", () => {
    render(<SectionHeading title="Boards" />);

    expect(screen.getByRole("heading", { name: "Boards" })).not.toHaveAttribute("tabindex");
  });

  it("shows the count as a figure outside the heading name", () => {
    render(<SectionHeading title="Boards" count={17} />);

    expect(screen.getByRole("heading", { name: "Boards" })).toBeInTheDocument();
    expect(screen.getByText("17")).toHaveClass("font-data", "text-figure", "text-muted-foreground");
  });

  it("shows a zero count when one is given and nothing when none is", () => {
    const { rerender, container } = render(<SectionHeading title="Channels" count={0} />);
    expect(screen.getByText("0")).toBeInTheDocument();

    rerender(<SectionHeading title="Channels" />);
    expect(container.querySelector(".font-data")).toBeNull();
  });

  it("reads a count label right after the figure, outside the heading, in the secondary ink", () => {
    const { container } = render(
      <SectionHeading
        title="To answer"
        count={5}
        countLabel="2 decisions, 3 approvals"
        actions={<a href="/resolution">Open the center</a>}
      />,
    );

    const heading = screen.getByRole("heading", { name: "To answer" });
    const label = screen.getByText("2 decisions, 3 approvals");
    expect(heading).not.toContainElement(label);
    expect(label).toHaveClass("text-small", "text-ink-2");
    expect(container.firstElementChild).toHaveTextContent(/^To answer52 decisions, 3 approvalsOpen the center$/);
    // On a narrow width the label wraps as its own item under the title instead of squeezing it.
    expect(label.parentElement).toBe(container.firstElementChild);
    expect(container.firstElementChild).toHaveClass("flex-wrap");
  });

  it("shows a count label without a count, and nothing extra without one", () => {
    const { container, rerender } = render(<SectionHeading title="To answer" countLabel="all answered" />);
    expect(screen.getByText("all answered")).toHaveClass("text-small");

    rerender(<SectionHeading title="To answer" count={5} />);
    expect(container.firstElementChild?.querySelectorAll(".text-small")).toHaveLength(0);
  });

  it("renders actions after the title, on the fine rule", () => {
    const { container } = render(
      <SectionHeading title="Boards" actions={<a href="/boards">See all 17</a>} />,
    );

    expect(screen.getByRole("link", { name: "See all 17" })).toBeInTheDocument();
    expect(container.firstElementChild?.className).toContain("border-b");
    expect(container.firstElementChild?.className).toContain("border-border");
  });

  it("merges a caller className on the outer element", () => {
    const { container } = render(<SectionHeading title="Boards" className="mt-10" />);

    expect(container.firstElementChild).toHaveClass("mt-10");
  });
});

describe("TotalsLine", () => {
  function renderTotals() {
    return render(
      <MemoryRouter>
        <TotalsLine
          items={[
            { key: "boards", value: 17, label: "boards", to: "/ws/boards" },
            { key: "cards", value: 2124, label: "cards" },
            { key: "channels", value: 0, label: "channels" },
          ]}
        />
      </MemoryRouter>,
    );
  }

  it("renders every item as a figure plus its label, zeros included", () => {
    const { container } = renderTotals();

    expect(container.firstElementChild).toHaveTextContent("17 boards · 2124 cards · 0 channels");
    expect(container.firstElementChild).toHaveClass("text-small", "text-ink-2");
    expect(screen.getByText("2124")).toHaveClass("font-data", "text-figure", "text-foreground");
    expect(screen.getByText("0")).toBeInTheDocument();
  });

  it("links the items that have a destination and leaves the rest as text", () => {
    renderTotals();

    const boards = screen.getByRole("link", { name: "17 boards" });
    expect(boards).toHaveAttribute("href", "/ws/boards");
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("gives each link a 24px hit area with a coarse pointer without moving a single line", () => {
    const { container } = renderTotals();
    const line = container.firstElementChild as HTMLElement;
    const link = screen.getByRole("link", { name: "17 boards" });

    // The link fills a 24px line box; the line's negative margin keeps one line where it was,
    // and wrapped lines step 24px apart, so neighbouring hit areas never overlap.
    expect(link).toHaveClass("pointer-coarse:inline-block", "pointer-coarse:leading-[24px]");
    expect(line).toHaveClass("pointer-coarse:leading-[24px]", "pointer-coarse:-my-[3px]");
  });

  it("hides the separators from assistive technology", () => {
    const { container } = renderTotals();
    const separators = [...container.querySelectorAll('[aria-hidden="true"]')];

    expect(separators).toHaveLength(2);
    separators.forEach((separator) => expect(separator).toHaveTextContent("·"));
  });

  it("renders nothing when there are no items", () => {
    const { container } = render(<TotalsLine items={[]} />);

    expect(container).toBeEmptyDOMElement();
  });
});

describe("RowList and Row", () => {
  it("renders a list of list items", () => {
    render(
      <RowList aria-label="Boards">
        <Row>Platform</Row>
        <Row>Decoy</Row>
      </RowList>,
    );

    const list = screen.getByRole("list", { name: "Boards" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    // WebKit drops the implicit list role once list styling is removed.
    expect(list).toHaveAttribute("role", "list");
  });

  it("separates rows with a fine rule and keeps them at least 44px tall on the 14px root", () => {
    render(
      <RowList>
        <Row>Platform</Row>
      </RowList>,
    );

    const row = screen.getByRole("listitem");
    expect(row.className).toContain("border-b");
    expect(row.className).toContain("border-border");
    expect(row.className).toContain("min-h-[44px]");
  });

  it("marks hover and keyboard focus with a boundary, not only a fill", () => {
    render(
      <RowList>
        <Row>Platform</Row>
      </RowList>,
    );

    const row = screen.getByRole("listitem");
    expect(row.className).toContain("hover:border-control");
    expect(row.className).toContain("has-[:focus-visible]:border-control");
  });

  it("passes props and refs through to the list and the row", () => {
    const listRef = createRef<HTMLUListElement>();
    const rowRef = createRef<HTMLLIElement>();
    render(
      <RowList ref={listRef} className="mt-2" data-testid="rows">
        <Row ref={rowRef} className="py-2" data-board-id="b1">
          Platform
        </Row>
      </RowList>,
    );

    expect(listRef.current).toBe(screen.getByTestId("rows"));
    expect(listRef.current).toHaveClass("mt-2");
    expect(rowRef.current).toHaveAttribute("data-board-id", "b1");
    expect(rowRef.current).toHaveClass("py-2");
  });
});
