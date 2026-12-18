// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderWithProviders, screen, userEvent } from "@/test/test-utils";

// Loading, failure and empty go through the shared shapes (ENCARGO 28).
const channelsQuery = vi.fn();
const refetch = vi.fn();
vi.mock("../../api/use-channels", () => ({
  useChannels: () => channelsQuery(),
  useCreateChannel: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateChannel: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteChannel: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { ChannelList } from "../ChannelList";

beforeEach(() => {
  refetch.mockReset();
  channelsQuery.mockReturnValue({ data: [], isLoading: false, isError: false, isFetching: false, refetch });
});

describe("ChannelList states", () => {
  it("holds the list's place in a busy region while loading", () => {
    channelsQuery.mockReturnValue({ data: undefined, isLoading: true, isError: false, isFetching: true, refetch });
    renderWithProviders(<ChannelList slug="acme" />);
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it("says the channels did not load, with Retry, instead of claiming there are none", async () => {
    const user = userEvent.setup();
    channelsQuery.mockReturnValue({ data: undefined, isLoading: false, isError: true, isFetching: false, refetch });
    renderWithProviders(<ChannelList slug="acme" />);

    expect(screen.getByRole("alert")).toContainElement(screen.getByRole("heading", { level: 2, name: "Channels did not load" }));
    expect(screen.queryByText("No channels yet")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalled();
  });

  it("names what is missing when there are no channels, leaving the page's one primary in the header", () => {
    renderWithProviders(<ChannelList slug="acme" />);

    expect(screen.getByRole("heading", { level: 2, name: "No channels yet" })).toBeInTheDocument();
    const create = screen.getAllByRole("button", { name: /new channel/i });
    expect(create).toHaveLength(2);
    expect(create[1]).toHaveClass("border-control");
  });
});
