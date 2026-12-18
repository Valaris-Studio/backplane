// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { fireEvent } from "@testing-library/react";
import { renderWithProviders, screen, userEvent, waitFor } from "@/test/test-utils";
import { RichTooltip } from "../rich-tooltip";

// Ruling 29.2, corrected. 1: a focusable child is the trigger (no wrapper role,
// no extra Tab stop, the description on the child) and its tip holds text only.
// 2: plain content with a text tip is one focusable element with no role.
// 3: plain content whose activation opens a panel is a control and says so
// (role, expanded state, popup kind) with nothing interactive inside it.
// Escape closes the open tip or panel first (WCAG 1.4.13).

describe("RichTooltip around a control", () => {
  it("adds no wrapper role and no second Tab stop around a button", async () => {
    const user = userEvent.setup();
    const { container } = renderWithProviders(
      <>
        <RichTooltip summary="Shows what happens">
          <button type="button">Observe</button>
        </RichTooltip>
        <button type="button">After</button>
      </>,
    );

    expect(container.querySelector("[role=button]")).toBeNull();
    await user.tab();
    expect(screen.getByRole("button", { name: "Observe" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "After" })).toHaveFocus();
  });

  it("describes the child itself while the tip is open", () => {
    renderWithProviders(
      <RichTooltip summary="The main view of the board">
        <a href="/kanban">Kanban</a>
      </RichTooltip>,
    );
    const link = screen.getByRole("link", { name: "Kanban" });

    fireEvent.focus(link);
    const tip = screen.getByRole("tooltip");

    expect(link).toHaveAttribute("aria-describedby", tip.id);
    expect(link.closest("[role=button]")).toBeNull();
  });

  it("drops the description once the tip closes", () => {
    renderWithProviders(
      <RichTooltip summary="Help">
        <button type="button">Do</button>
      </RichTooltip>,
    );
    const button = screen.getByRole("button", { name: "Do" });

    fireEvent.focus(button);
    fireEvent.blur(button);

    expect(button).not.toHaveAttribute("aria-describedby");
  });

  it("keeps a link out of a control's tip: the tip holds text only", () => {
    renderWithProviders(
      <RichTooltip
        summary="Adds a stage"
        panel={{ callouts: [{ text: "Stages run in order." }], links: [{ label: "Stage guide", href: "https://example.com/stages" }] }}
      >
        <button type="button">New stage</button>
      </RichTooltip>,
    );
    fireEvent.focus(screen.getByRole("button", { name: "New stage" }));

    const tip = screen.getByRole("tooltip");
    expect(tip).toHaveTextContent("Stages run in order.");
    expect(tip.querySelector("a")).toBeNull();
    expect(tip).not.toHaveTextContent("Stage guide");
  });

  it("keeps a detail panel readable by showing it inside the tip", () => {
    renderWithProviders(
      <RichTooltip summary="Rejects the request" panel={{ examples: ["The runner stops and reports why."] }}>
        <button type="button">Reject</button>
      </RichTooltip>,
    );
    fireEvent.focus(screen.getByRole("button", { name: "Reject" }));

    expect(screen.getByRole("tooltip")).toHaveTextContent("The runner stops and reports why.");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("RichTooltip with a detail panel around a control", () => {
  // The panel reads inside the tip, so the pointer must be able to reach it
  // (WCAG 1.4.13, hoverable): crossing from the control onto the tip keeps it.
  it("stays open while the pointer moves from the control onto the tip", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <RichTooltip summary="Adds a stage" panel={{ callouts: [{ text: "Stages run in order." }] }}>
        <button type="button">New stage</button>
      </RichTooltip>,
    );

    await user.hover(screen.getByRole("button", { name: "New stage" }));
    const tip = await screen.findByRole("tooltip");
    await user.unhover(screen.getByRole("button", { name: "New stage" }));
    await user.hover(tip);
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(screen.getByRole("tooltip")).toBe(tip);
    expect(tip).toHaveTextContent("Stages run in order.");

    await user.unhover(tip);
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
  });
});

describe("RichTooltip around plain text", () => {
  it("renders one focusable element that is not a fake button", async () => {
    const user = userEvent.setup();
    const { container } = renderWithProviders(
      <RichTooltip summary="Cards in this column">
        <span>12</span>
      </RichTooltip>,
    );

    expect(container.querySelector("[role=button]")).toBeNull();
    await user.tab();
    expect(document.activeElement).toHaveTextContent("12");
    expect(document.activeElement).not.toHaveAttribute("role");
    expect(screen.getByRole("tooltip")).toHaveTextContent("Cards in this column");
  });
});

describe("RichTooltip around plain content that opens a panel", () => {
  function renderStatusHelp() {
    return renderWithProviders(
      <RichTooltip summary="What a status means" panel={{ examples: ["Blocked waits on someone else."] }}>
        <span>About status</span>
      </RichTooltip>,
    );
  }

  it("is a button named by its own text that opens a dialog", () => {
    renderStatusHelp();
    const trigger = screen.getByRole("button", { name: "About status" });

    expect(trigger.tagName).toBe("SPAN");
    expect(trigger).toHaveAttribute("tabindex", "0");
    expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("toggles its expanded state with Enter and Space, and Escape closes the panel and returns focus", async () => {
    const user = userEvent.setup();
    renderStatusHelp();
    const trigger = screen.getByRole("button", { name: "About status" });

    trigger.focus();
    await user.keyboard("{Escape}");
    await user.keyboard("{Enter}");
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("dialog")).toHaveTextContent("Blocked waits on someone else.");

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveFocus();

    await user.keyboard(" ");
    expect(trigger).toHaveAttribute("aria-expanded", "true");
  });

  it("is never a button around a control: a badge with its own remove button gets a text tip instead", async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn();
    renderWithProviders(
      <RichTooltip summary="Reads files" panel={{ examples: ["Read src/app.ts"] }}>
        <span>
          Read
          <button type="button" aria-label="Remove Read" onClick={onRemove}>
            x
          </button>
        </span>
      </RichTooltip>,
    );

    expect(screen.getAllByRole("button")).toEqual([screen.getByRole("button", { name: "Remove Read" })]);
    await user.click(screen.getByRole("button", { name: "Remove Read" }));
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();

    const badge = screen.getByText("Read").closest<HTMLElement>('[tabindex="0"]');
    expect(badge).not.toBeNull();
    fireEvent.focus(badge!);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Read src/app.ts");
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the help of a disabled control reachable from one stop around it", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <RichTooltip summary="Uploading, wait for it to finish">
        <button type="button" disabled>
          Upload
        </button>
      </RichTooltip>,
    );

    await user.tab();
    expect(document.activeElement).toContainElement(screen.getByRole("button", { name: "Upload" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent("Uploading");
  });
});

describe("RichTooltip and Escape", () => {
  it("closes a tip opened by hover", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <RichTooltip summary="The main view">
        <a href="/kanban">Kanban</a>
      </RichTooltip>,
    );

    await user.hover(screen.getByRole("link", { name: "Kanban" }));
    expect(await screen.findByRole("tooltip")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("closes a tip opened by focus, and spends that Escape on the tip alone", () => {
    const pageEscape = vi.fn();
    document.addEventListener("keydown", pageEscape);
    renderWithProviders(
      <RichTooltip summary="Help">
        <button type="button">Do</button>
      </RichTooltip>,
    );
    const button = screen.getByRole("button", { name: "Do" });

    fireEvent.focus(button);
    fireEvent.keyDown(button, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(pageEscape).not.toHaveBeenCalled();

    fireEvent.keyDown(button, { key: "Escape" });
    expect(pageEscape).toHaveBeenCalledTimes(1);
    document.removeEventListener("keydown", pageEscape);
  });
});
