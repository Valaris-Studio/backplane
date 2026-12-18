// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import { StuckReasonsPanel } from "../StuckReasonsPanel";
import type { StuckReason } from "../../utils/stuckReasons";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";
import ptBR from "@/i18n/locales/pt-BR.json";

describe("StuckReasonsPanel", () => {
  it("shows the all-clear copy when no reasons apply", () => {
    renderWithProviders(<StuckReasonsPanel reasons={[]} />);
    // The all-clear copy from i18n key `agentic.card.stuckAllClear`.
    expect(
      screen.getByText(/runners can pick this up on the next tick/i),
    ).toBeInTheDocument();
  });

  it("renders one card per reason with its title and body", () => {
    const reasons: StuckReason[] = [
      { key: "blockedColumn" },
      { key: "requestChanges" },
    ];
    renderWithProviders(<StuckReasonsPanel reasons={reasons} />);
    expect(screen.getByText("The column is marked as blocked")).toBeInTheDocument();
    expect(screen.getByText(/runners skip every card in a blocked column/i)).toBeInTheDocument();
    expect(screen.getByText("A review requested changes")).toBeInTheDocument();
    expect(screen.getByText(/latest review decision on this card asks for changes/i)).toBeInTheDocument();
  });

  it("interpolates the count into plural reasons", () => {
    const reasons: StuckReason[] = [
      { key: "recentFailures", values: { count: 3 } },
    ];
    renderWithProviders(<StuckReasonsPanel reasons={reasons} />);
    expect(screen.getByText("3 recent executions failed")).toBeInTheDocument();
  });

  it("states each reason as a row whose lamp says whether it failed or waits on a person", () => {
    const reasons: StuckReason[] = [
      { key: "recentFailures", values: { count: 2 } },
      { key: "noHero" },
      { key: "stale", values: { days: 9 } },
    ];
    renderWithProviders(<StuckReasonsPanel reasons={reasons} />);
    const rows = screen.getAllByRole("listitem");
    expect(rows.map((row) => row.querySelector("[data-lamp]")?.getAttribute("data-lamp"))).toEqual([
      "failure", "waiting", "idle",
    ]);
  });

  it("marks the all-clear with the done lamp rather than a boxed callout", () => {
    renderWithProviders(<StuckReasonsPanel reasons={[]} />);
    expect(screen.getByText(/runners can pick this up/i).closest("[data-status]")).toHaveAttribute("data-status", "done");
  });

  it("sets a true identifier in the data face, never between backticks", () => {
    const { container } = renderWithProviders(<StuckReasonsPanel reasons={[{ key: "needsAdvisor" }]} />);
    expect(screen.getByText("needs-advisor")).toHaveClass("font-data");
    expect(container.textContent).not.toContain("`");
  });

  it.each([["en", en], ["es", es], ["pt-BR", ptBR]] as const)(
    "writes every stuck reason in %s product language, without backticks",
    (_locale, catalog) => {
      const reasons = Object.entries(catalog.agentic.card).filter(([key]) => key.startsWith("reason"));
      expect(reasons.length).toBeGreaterThan(0);
      for (const [key, copy] of reasons) {
        for (const text of Object.values(copy as Record<string, string>)) {
          expect(text, key).not.toContain("`");
          expect(text, key).not.toContain("—");
          if (catalog !== en) expect(text, key).not.toMatch(/\b(scheduler|blocked|feedback|tick|backoff|parsead|rework|mergea|discover)\b/i);
        }
      }
    },
  );

  it("renders nothing when suppressed (card is in a done column)", () => {
    const { container } = renderWithProviders(
      <StuckReasonsPanel
        reasons={[{ key: "blockedColumn" }]}
        suppressed
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
