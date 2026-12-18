// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderWithProviders, screen, userEvent, within } from "@/test/test-utils";
import type { Resource } from "@/types/resource";

// Loading, failure, no-access, empty and no-match go through the shared shapes (ENCARGO 28),
// and the drag layer speaks the page's language and claims no keyboard drag (K2, ruling 29.9).
const useResourcesMock = vi.fn();
const refetch = vi.fn();
vi.mock("@/features/resources/api/use-resources", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useResources: (...args: unknown[]) => useResourcesMock(...args),
  useTags: () => ({ data: [] }),
}));

import { ResourceList } from "../ResourceList";

function file(overrides: Partial<Resource> = {}): Resource {
  return {
    id: "res-1", name: "spec.pdf", resource_type: "file", parent_id: null, board_id: null, size_bytes: 67,
    metadata: { tags: [] }, created_at: "2026-04-24T00:00:00Z", updated_at: "2026-04-24T00:00:00Z", ...overrides,
  } as Resource;
}

function stub(overrides: Record<string, unknown> = {}) {
  useResourcesMock.mockReturnValue({ data: [file()], isLoading: false, isFetching: false, error: null, isUnavailable: false, refetch, ...overrides });
}

beforeEach(() => {
  window.localStorage.clear();
  refetch.mockReset();
  stub();
});

describe("ResourceList states", () => {
  it("holds the list's place while loading and says what is loading after two seconds", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      stub({ data: undefined, isLoading: true });
      renderWithProviders(<ResourceList slug="acme" />);
      expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
      await act(async () => {
        vi.advanceTimersByTime(2000);
      });
      expect(screen.getByText("Loading resources…")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("says the list did not load, as an alert with a heading and Retry", async () => {
    const user = userEvent.setup();
    stub({ data: undefined, error: new Error("boom") });
    renderWithProviders(<ResourceList slug="acme" />);

    const failure = screen.getByRole("alert");
    expect(within(failure).getByRole("heading", { level: 2, name: "Resources did not load" })).toBeInTheDocument();
    await user.click(within(failure).getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalled();
  });

  it("shows lost access as the quiet no-access shape, not an alert", () => {
    stub({ data: undefined, isUnavailable: true });
    renderWithProviders(<ResourceList slug="acme" />);

    expect(screen.getByRole("heading", { level: 2, name: "Resources unavailable" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("names an empty place, and tells a search that matched nothing apart from it", async () => {
    stub({ data: [] });
    const { unmount } = renderWithProviders(<ResourceList slug="acme" />);
    expect(screen.getByRole("heading", { level: 2, name: "No resources yet" })).toBeInTheDocument();
    unmount();

    const user = userEvent.setup();
    renderWithProviders(<ResourceList slug="acme" />);
    await user.type(screen.getByPlaceholderText("Search files..."), "zzz");
    expect(await screen.findByRole("heading", { level: 2, name: "No resources match" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "No resources yet" })).not.toBeInTheDocument();
  });

  it("gives drag instructions that state the keyboard path, and no row poses as a button", () => {
    renderWithProviders(<ResourceList slug="acme" />);

    const instructions = Array.from(document.querySelectorAll('[id^="DndDescribedBy"]'));
    expect(instructions.map((node) => node.textContent)).toContain(
      "To move this item into a folder, drag it with a pointer. With a keyboard, use Move to... in its actions.",
    );
    const list = screen.getByRole("list", { name: /resources/i });
    expect(list.querySelector('[aria-roledescription], [role="button"]')).toBeNull();
  });
});
