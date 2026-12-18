// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import { PipelineHealthBanner } from "../PipelineHealthBanner";
import type { PipelineHealthSummary } from "@/features/agents/utils/lifecycle-graph";

function clause(name: RegExp) {
  return screen.getByText(name).closest("li");
}

describe("PipelineHealthBanner", () => {
  it("shows the all-clear state when ok, unlit", () => {
    const health: PipelineHealthSummary = {
      ok: true,
      strandCount: 0,
      danglingCount: 0,
      missingFailureFallbackCount: 0,
      affectedRoles: [],
    };
    const { container } = renderWithProviders(<PipelineHealthBanner health={health} />);
    expect(screen.getByText(/no dead-ends detected/i)).toBeInTheDocument();
    expect(container.querySelector('[data-lamp="failure"], [data-lamp="waiting"]')).toBeNull();
  });

  it("summarizes counts and affected roles when issues exist", () => {
    const health: PipelineHealthSummary = {
      ok: false,
      strandCount: 2,
      danglingCount: 1,
      missingFailureFallbackCount: 0,
      affectedRoles: ["reviewer", "implementer"],
    };
    renderWithProviders(<PipelineHealthBanner health={health} />);
    expect(clause(/dead-ends/i)).toHaveTextContent(/2\s*dead-ends/i);
    expect(clause(/broken link/i)).toHaveTextContent(/1\s*broken link/i);
    expect(screen.getByText(/reviewer, implementer/i)).toBeInTheDocument();
  });

  it("says each problem with its lamp and figure, and leaves zero counts out", () => {
    const health: PipelineHealthSummary = {
      ok: false,
      strandCount: 0,
      danglingCount: 3,
      missingFailureFallbackCount: 2,
      affectedRoles: ["reviewer"],
    };
    renderWithProviders(<PipelineHealthBanner health={health} />);
    expect(screen.queryByText(/dead-end/i)).toBeNull();
    expect(clause(/broken links/i)!.querySelector("[data-lamp]")).toHaveAttribute("data-lamp", "failure");
    expect(clause(/without on_failure/i)!.querySelector("[data-lamp]")).toHaveAttribute("data-lamp", "waiting");
    expect(clause(/without on_failure/i)).toHaveTextContent(/2\s*decisions without on_failure/i);
  });
});
