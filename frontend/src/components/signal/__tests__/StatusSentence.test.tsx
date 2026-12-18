// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StatusSentence, type StatusClause } from "@/components/signal";

const SENTENCE_LABEL = "What needs attention";
const QUIET = "Nothing needs you right now.";

function renderSentence(clauses: StatusClause[], quiet: string = QUIET) {
  return render(
    <MemoryRouter>
      <StatusSentence clauses={clauses} quiet={quiet} label={SENTENCE_LABEL} />
    </MemoryRouter>,
  );
}

describe("StatusSentence", () => {
  it("renders each clause as a link whose name reads as a phrase", () => {
    renderSentence([
      { key: "decisions", count: 2, kind: "waiting", label: "decisions waiting on you", to: "/ws/decisions" },
      { key: "overdue", count: 3, kind: "overdue", label: "overdue cards", to: "/ws/boards?due=overdue" },
    ]);

    const sentence = screen.getByRole("navigation", { name: SENTENCE_LABEL });
    const decisions = within(sentence).getByRole("link", { name: "2 decisions waiting on you" });
    const overdue = within(sentence).getByRole("link", { name: "3 overdue cards" });

    expect(decisions).toHaveAttribute("href", "/ws/decisions");
    expect(overdue).toHaveAttribute("href", "/ws/boards?due=overdue");
  });

  it("shows lamp, figure and label inside every clause", () => {
    renderSentence([
      { key: "live", count: 1, kind: "live", label: "execution in progress", to: "/ws/runners" },
    ]);

    const clause = screen.getByRole("link", { name: "1 execution in progress" });
    expect(clause.querySelector('[data-lamp="live"]')).toHaveAttribute("aria-hidden", "true");
    expect(within(clause).getByText("1").className).toContain("font-data");
    expect(within(clause).getByText("execution in progress")).toBeInTheDocument();
  });

  it("keeps every clause a separate list item so it wraps as a whole unit", () => {
    renderSentence([
      { key: "a", count: 1, kind: "failure", label: "Git connection failing", to: "/a" },
      { key: "b", count: 2, kind: "waiting", label: "decisions waiting on you", to: "/b" },
    ]);

    const list = screen.getByRole("list");
    expect(list).toHaveAttribute("role", "list");
    expect(list).toHaveClass("text-lead");
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("1 Git connection failing");
    expect(items[1]).toHaveTextContent("2 decisions waiting on you");
  });

  it("renders a clause with onClick as a button", async () => {
    const user = userEvent.setup();
    const openApprovals = vi.fn();
    renderSentence([
      { key: "approvals", count: "50+", kind: "waiting", label: "pending approvals", onClick: openApprovals },
    ]);

    const button = screen.getByRole("button", { name: "50+ pending approvals" });
    expect(button).toHaveAttribute("type", "button");
    await user.click(button);
    expect(openApprovals).toHaveBeenCalledTimes(1);
  });

  it("does not render clauses whose count is zero", () => {
    renderSentence([
      { key: "zero", count: 0, kind: "failure", label: "failing runs", to: "/zero" },
      { key: "zero-text", count: "0", kind: "overdue", label: "overdue cards", to: "/zero-text" },
      { key: "one", count: 1, kind: "waiting", label: "decision waiting on you", to: "/one" },
    ]);

    expect(screen.queryByText("failing runs")).not.toBeInTheDocument();
    expect(screen.queryByText("overdue cards")).not.toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("renders the quiet sentence as plain text when every count is zero", () => {
    renderSentence([{ key: "zero", count: 0, kind: "failure", label: "failing runs", to: "/zero" }]);

    expect(screen.getByText(QUIET)).toHaveClass("text-lead", "text-muted-foreground");
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(document.querySelector("[data-lamp]")).toBeNull();
  });

  it("renders the quiet sentence when there are no clauses at all", () => {
    renderSentence([]);

    expect(screen.getByText(QUIET)).toBeInTheDocument();
  });

  it("omits the lamp for a clause without a kind", () => {
    renderSentence([{ key: "plain", count: 4, label: "open cards", to: "/open" }]);

    const clause = screen.getByRole("link", { name: "4 open cards" });
    expect(clause.querySelector("[data-lamp]")).toBeNull();
  });

  it("renders a clause with neither link nor action as static text", () => {
    renderSentence([{ key: "static", count: 5, kind: "review", label: "in review" }]);

    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByRole("listitem")).toHaveTextContent("5 in review");
  });

  it("passes a caller className to the outer element in both states", () => {
    const { container, rerender } = render(
      <MemoryRouter>
        <StatusSentence
          clauses={[{ key: "a", count: 1, label: "open card", to: "/a" }]}
          quiet={QUIET}
          label={SENTENCE_LABEL}
          className="mt-3"
        />
      </MemoryRouter>,
    );
    expect(container.firstElementChild).toHaveClass("mt-3");

    rerender(
      <MemoryRouter>
        <StatusSentence clauses={[]} quiet={QUIET} label={SENTENCE_LABEL} className="mt-3" />
      </MemoryRouter>,
    );
    expect(container.firstElementChild).toHaveClass("mt-3");
  });
});
