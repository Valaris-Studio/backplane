// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { renderWithProviders as render, screen } from "@/test/test-utils";
import type { DisplayState } from "@/types/agent-session";
import { SessionStateBadge } from "../SessionStateBadge";

const session = { display_state: "active" as DisplayState, capture_gaps: 0, ended_reason: null, coverage: "activity" as const };

describe("a session's state", () => {
  it.each([
    ["active", "Live", "live"],
    ["idle", "Idle", "idle"],
    ["ended", "Ended", "done"],
    ["incomplete", "Incomplete", "idle"],
    ["paused", "Paused", "idle"],
    ["disconnected", "Disconnected", "idle"],
  ] as const)("reads %s as a lamp plus the word %j", (state, word, lamp) => {
    render(<SessionStateBadge session={{ ...session, display_state: state }} />);

    expect(screen.getByText(word).closest("[data-status]")).toHaveAttribute("data-status", lamp);
  });

  it("says a usage-only session carries usage only, unlit", () => {
    render(<SessionStateBadge session={{ ...session, coverage: "usage_only" }} />);

    expect(screen.getByText("Usage only").closest("[data-status]")).toHaveAttribute("data-status", "idle");
  });

  it("keeps the explanation of an incomplete capture with its word", () => {
    render(<SessionStateBadge session={{ ...session, display_state: "incomplete", capture_gaps: 2 }} />);

    expect(screen.getByText("Incomplete").closest("[title]")).toHaveAttribute("title", "2 records weren't captured");
  });

  it("never moves on its own, not even while live", () => {
    const { container } = render(<SessionStateBadge session={session} />);

    expect(container.querySelector("[class*='animate-']")).toBeNull();
  });
});
