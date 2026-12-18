// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderWithProviders, screen, userEvent, within } from "@/test/test-utils";
import type { Channel } from "@/types/channel";

const CHANNELS: Channel[] = [
  {
    id: "ch-1",
    workspace_id: "ws-1",
    name: "Client inbox",
    channel_type: "email",
    contact_value: "ops@client.example",
    description: "Weekly status goes here",
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-01T00:00:00Z",
  } as Channel,
];

vi.mock("../../api/use-channels", () => ({
  useChannels: () => ({ data: CHANNELS, isLoading: false }),
  useCreateChannel: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateChannel: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteChannel: () => ({ mutate: vi.fn(), isPending: false }),
}));

const staggerChildren = vi.fn();
vi.mock("@/lib/animations", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  staggerChildren: (...args: unknown[]) => staggerChildren(...args),
}));

import { ChannelList } from "../ChannelList";

beforeEach(() => staggerChildren.mockClear());

describe("ChannelList as rows", () => {
  it("lists channels as rows, each one button carrying name, type, contact and description", () => {
    renderWithProviders(<ChannelList slug="acme" />);

    const list = screen.getByRole("list", { name: "Channels" });
    const row = within(list).getByRole("listitem");
    const open = within(row).getByRole("button", { name: /Client inbox/ });
    // The type is product vocabulary, said in the reader's language, not the stored key.
    expect(open).toHaveTextContent("Email");
    expect(screen.queryByText(/keep outreach paths/i)).not.toBeInTheDocument();
    expect(open).toHaveTextContent("ops@client.example");
    expect(open).toHaveTextContent("Weekly status goes here");
  });

  it("opens the channel editor from its row", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderWithProviders(<ChannelList slug="acme" />);

    await user.click(screen.getByRole("button", { name: /Client inbox/ }));

    expect(await screen.findByDisplayValue("ops@client.example")).toBeInTheDocument();
  });

  it("runs no entrance animation", () => {
    renderWithProviders(<ChannelList slug="acme" />);

    expect(staggerChildren).not.toHaveBeenCalled();
  });
});
