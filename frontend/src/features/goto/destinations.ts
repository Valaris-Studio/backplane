// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  AudioWaveform,
  Bookmark,
  Bot,
  FileText,
  FolderOpen,
  GitMerge,
  GraduationCap,
  History,
  Kanban,
  LayoutDashboard,
  MessageSquare,
  Settings,
  ShieldCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import { resolutionCenterLink } from "@/features/resolution/decision-links";

export type DestinationKey =
  | "dashboard"
  | "resolution"
  | "approvals"
  | "boards"
  | "mergeQueue"
  | "notes"
  | "resources"
  | "sessions"
  | "history"
  | "runner"
  | "skills"
  | "members"
  | "channels"
  | "settings";

export type DestinationGroup = "work" | "context" | "agents" | "team";

export interface WorkspaceDestination {
  key: DestinationKey;
  labelKey: string;
  icon: LucideIcon;
  href: (slug: string) => string;
  group?: DestinationGroup;
  // Indented under the entry above it.
  sub?: boolean;
  // Shown only where this Backplane accepts Companion sessions.
  requiresCompanion?: boolean;
  // Pinned to the rail's foot rather than its list.
  foot?: boolean;
}

const inWorkspace = (path: string) => (slug: string) => `/${slug}${path}`;

// The fourteen places a workspace offers, in rail order. The rail, the
// go-to palette, the mobile bar and the breadcrumbs all read this one list,
// so a destination cannot exist in one and be missing from another.
export const WORKSPACE_DESTINATIONS: readonly WorkspaceDestination[] = [
  { key: "dashboard", labelKey: "nav.dashboard", icon: LayoutDashboard, href: inWorkspace("") },
  { key: "resolution", labelKey: "resolution.title", icon: Bookmark, href: (slug) => resolutionCenterLink(slug) },
  { key: "approvals", labelKey: "nav.approvals", icon: ShieldCheck, href: inWorkspace("/approvals"), sub: true },
  { key: "boards", labelKey: "nav.boards", icon: Kanban, href: inWorkspace("/boards"), group: "work" },
  { key: "mergeQueue", labelKey: "nav.mergeQueue", icon: GitMerge, href: inWorkspace("/merge-queue"), group: "work" },
  { key: "notes", labelKey: "nav.notes", icon: FileText, href: inWorkspace("/notes"), group: "context" },
  { key: "resources", labelKey: "nav.resources", icon: FolderOpen, href: inWorkspace("/resources"), group: "context" },
  { key: "sessions", labelKey: "nav.sessions", icon: AudioWaveform, href: inWorkspace("/sessions"), group: "context", requiresCompanion: true },
  { key: "history", labelKey: "nav.history", icon: History, href: inWorkspace("/history"), group: "context" },
  { key: "runner", labelKey: "nav.agents", icon: Bot, href: inWorkspace("/runner"), group: "agents" },
  { key: "skills", labelKey: "nav.skills", icon: GraduationCap, href: inWorkspace("/skills"), group: "agents" },
  { key: "members", labelKey: "nav.members", icon: Users, href: inWorkspace("/members"), group: "team" },
  { key: "channels", labelKey: "nav.channels", icon: MessageSquare, href: inWorkspace("/channels"), group: "team" },
  { key: "settings", labelKey: "nav.settings", icon: Settings, href: inWorkspace("/settings"), foot: true },
];

export const DESTINATION_GROUP_LABEL_KEYS: Record<DestinationGroup, string> = {
  work: "shell.rail.groups.work",
  context: "shell.rail.groups.context",
  agents: "shell.rail.groups.agents",
  team: "shell.rail.groups.team",
};

export function availableDestinations(companionEnabled: boolean): WorkspaceDestination[] {
  return WORKSPACE_DESTINATIONS.filter((destination) => !destination.requiresCompanion || companionEnabled);
}

// The dashboard is active only on its own path; every other place also owns
// the pages beneath it (a board belongs to Boards), matched on whole segments.
export function isDestinationActive(destination: WorkspaceDestination, slug: string, pathname: string): boolean {
  const href = destination.href(slug);
  if (href.includes("?")) return false;
  if (destination.key === "dashboard") return pathname === href || pathname === `${href}/`;
  return pathname === href || pathname.startsWith(`${href}/`);
}
