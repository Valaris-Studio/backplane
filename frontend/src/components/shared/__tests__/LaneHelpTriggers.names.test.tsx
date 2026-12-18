// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import type { ReactElement } from "react";
import { renderWithProviders, screen } from "@/test/test-utils";

import type { Channel } from "@/types/channel";
import type { Resource } from "@/types/resource";

// A help icon beside a field opens an explanation: it is named after that help ("About tags"),
// never after the field or its placeholder ("Tags", "Select role"), which would say the icon
// is the field itself.
vi.mock("@/components/shared/RichTextEditor", () => ({ RichTextEditor: () => null }));

import { AddMemberDialog } from "@/features/members/components/AddMemberDialog";
import { CreateNoteDialog } from "@/features/notes/components/CreateNoteDialog";
import { CreateChannelDialog } from "@/features/channels/components/CreateChannelDialog";
import { ChannelEditor } from "@/features/channels/components/ChannelEditor";
import { ResourceEditor } from "@/features/resources/components/ResourceEditor";
import { ScopeSection } from "@/features/definitions/components/sections/ScopeSection";

const channel = {
  id: "ch-1", workspace_id: "ws-1", name: "Client inbox", channel_type: "email", contact_value: "ops@client.example",
  description: "", created_at: "2026-04-01T00:00:00Z", updated_at: "2026-04-01T00:00:00Z",
} as Channel;
const resource = {
  id: "res-1", name: "spec.pdf", resource_type: "file", parent_id: null, board_id: null, size_bytes: 67,
  metadata: { tags: [] }, created_at: "2026-04-24T00:00:00Z", updated_at: "2026-04-24T00:00:00Z",
} as unknown as Resource;

describe("help icons in this lane name the help they open", () => {
  it.each<[string, () => ReactElement, string[]]>([
    ["AddMemberDialog", () => <AddMemberDialog slug="acme" open onOpenChange={() => {}} />, ["About member roles"]],
    ["CreateNoteDialog", () => <CreateNoteDialog slug="acme" open onOpenChange={() => {}} />, ["About where a note lives"]],
    ["CreateChannelDialog", () => <CreateChannelDialog slug="acme" open onOpenChange={() => {}} />, ["About channel types", "About the contact"]],
    ["ChannelEditor", () => <ChannelEditor channel={channel} slug="acme" open onOpenChange={() => {}} />, ["About channel types"]],
    ["ResourceEditor", () => <ResourceEditor resource={resource} slug="acme" open onOpenChange={() => {}} />, ["About tags"]],
    ["ScopeSection", () => <ScopeSection value="" onChange={() => {}} workspaceSlug="acme" />, ["About the scope"]],
  ])("%s", (_name, view, names) => {
    renderWithProviders(view());
    for (const name of names) {
      // The trigger is named by its content, the icon's label. A sheet's entry animation leaves
      // its content hidden in jsdom, where no name is computed, so the label is read off the icon.
      const icon = screen.getByLabelText(name, { selector: "svg" });
      expect(icon.closest('[role="button"]')).toHaveAttribute("aria-haspopup", "dialog");
    }
  });
});
