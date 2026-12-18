// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { renderNavigationRouter } from "@/test/navigation-router";
import { useNavigationGuard } from "../NavigationGuardProvider";

function Editor({ dirty = false }: { dirty?: boolean }) {
  useNavigationGuard({ isDirty: dirty, canSave: true, save: async () => true });
  return <p>Editor</p>;
}

function guardErrors(error: ReturnType<typeof vi.spyOn>) {
  return error.mock.calls.filter((call: unknown[]) => String(call[0]).includes("useNavigationGuard"));
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

// Without its provider a guard registers nowhere and leaving with unsaved
// changes is never blocked. That used to fail silently (the dev server can hand
// a page two copies of the provider's module, each with its own context).
describe("useNavigationGuard without its provider", () => {
  it("says so once in development, naming the hook and the provider, however often it renders", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { rerender } = render(<StrictMode><Editor /></StrictMode>);
    rerender(<StrictMode><Editor dirty /></StrictMode>);
    expect(guardErrors(error)).toHaveLength(1);
    expect(String(guardErrors(error)[0]![0])).toMatch(/useNavigationGuard.*NavigationGuardProvider/);
  });

  it("stays quiet in a production build, as before", () => {
    vi.stubEnv("DEV", false);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<Editor dirty />);
    expect(error).not.toHaveBeenCalled();
  });

  it("stays quiet under its provider", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    renderNavigationRouter([{ path: "/", element: <Editor dirty /> }]);
    await screen.findByText("Editor");
    expect(guardErrors(error)).toEqual([]);
  });
});
