// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { TFunction } from "i18next";

export interface Crumb {
  key: string;
  label: string;
  to: string;
  // A session title is a captured prompt: shown as typed, never re-cased.
  verbatim?: boolean;
}

export interface RouteTrail {
  crumbs: Crumb[];
  // Most specific first, for the document title.
  titleParts: string[];
}

// Names the chrome found in the query cache; absent ones fall back to a
// generic noun, never to the raw id or slug from the address.
export interface TrailNames {
  workspace?: string;
  board?: string;
  session?: string;
  agent?: string;
  team?: string;
  template?: string;
  // A documentation section's localized title.
  section?: string;
}

export type TrailParams = Partial<
  Record<"boardId" | "sessionId" | "agentId" | "executionId" | "teamId" | "templateRef" | "sectionSlug", string>
>;

// Static route segments carry product vocabulary, so they use the same
// translations as the rail and the tabs.
const SEGMENT_LABEL_KEYS: Record<string, string> = {
  boards: "nav.boards",
  sessions: "nav.sessions",
  devices: "shell.crumbs.devices",
  notes: "nav.notes",
  resources: "nav.resources",
  channels: "nav.channels",
  members: "nav.members",
  approvals: "nav.approvals",
  history: "nav.history",
  documentation: "nav.documentation",
  settings: "nav.settings",
  skills: "nav.skills",
  "merge-queue": "nav.mergeQueue",
  "component-list": "shell.crumbs.components",
  runner: "nav.agents",
  overview: "runnerTabs.overview",
  pipeline: "runnerTabs.pipeline",
  roles: "runnerTabs.roles",
  prompts: "runnerTabs.prompts",
  runners: "runnerTabs.runners",
  teams: "runnerTabs.teams",
  activity: "runnerTabs.activity",
  loops: "runnerTabs.loops",
};

// A loop template's tabs (/runner/loops/:templateRef/:tab). Kept here rather
// than imported, so the trail does not pull the template page into the shell.
const LOOP_TEMPLATE_TABS = new Set(["profile", "prompts", "slots", "rails", "contract", "versions", "sharing"]);

// Address segments with no page of their own (/runner/executions/:id,
// /teams/:id): a crumb would link nowhere.
const SEGMENTS_WITHOUT_PAGE_BEFORE_ID = new Set(["executions", "teams"]);

// The board's tabs sit right under its title, so the trail stops at the
// board; the tab still names the browser tab.
const BOARD_TAB_LABEL_KEYS: Record<string, string> = {
  kanban: "boardTabs.kanban",
  definitions: "boardTabs.definitions",
  resources: "boardTabs.resources",
  notes: "boardTabs.notes",
  history: "boardTabs.history",
  timeline: "boardTabs.timeline",
  git: "boardTabs.git",
  alerts: "boardTabs.alerts",
};

function humanize(segment: string): string {
  return decodeURIComponent(segment).replace(/-/g, " ");
}

export function workspaceTrail({
  pathname,
  slug,
  params,
  names,
  t,
}: {
  pathname: string;
  slug: string;
  params: TrailParams;
  names: TrailNames;
  t: TFunction;
}): RouteTrail {
  const segments = pathname.split("/").filter(Boolean);
  const workspaceLabel = names.workspace ?? t("common.workspace");
  const crumbs: Crumb[] = [
    { key: "workspaces", label: t("nav.workspaces"), to: "/" },
    { key: "workspace", label: workspaceLabel, to: `/${slug}` },
  ];
  let boardTab: string | undefined;

  segments.slice(1).forEach((segment, offset) => {
    const index = offset + 1;
    const to = "/" + segments.slice(0, index + 1).join("/");
    const previous = segments[index - 1];
    const next = segments[index + 1];

    if (previous === params.boardId && segments[index - 2] === "boards" && BOARD_TAB_LABEL_KEYS[segment]) {
      boardTab = t(BOARD_TAB_LABEL_KEYS[segment]);
      return;
    }
    if (SEGMENTS_WITHOUT_PAGE_BEFORE_ID.has(segment) && next !== undefined && Object.values(params).includes(next)) {
      return;
    }

    let label: string;
    let verbatim = false;
    if (segment === params.boardId && previous === "boards") label = names.board ?? t("shell.crumbs.board");
    else if (segment === params.sessionId) {
      label = names.session ?? t("sessions.detail.label");
      verbatim = true;
    } else if (segment === params.agentId) label = names.agent ?? t("shell.crumbs.runner");
    else if (segment === params.executionId) label = t("shell.crumbs.execution");
    else if (segment === params.teamId) label = names.team ?? t("shell.crumbs.team");
    else if (segment === params.templateRef) label = names.template ?? t("shell.crumbs.loopTemplate");
    // Checked before the general map: "prompts" there is the console's tab.
    else if (previous === params.templateRef && LOOP_TEMPLATE_TABS.has(segment)) label = t(`loopTemplates.detail.tabs.${segment}`);
    else if (segment === params.sectionSlug && previous === "documentation") label = names.section ?? humanize(segment);
    else if (SEGMENT_LABEL_KEYS[segment]) label = t(SEGMENT_LABEL_KEYS[segment]);
    else label = humanize(segment);

    crumbs.push({ key: to, label, to, verbatim });
  });

  // "Boards" adds nothing to a browser tab already named after the board.
  const titleCrumbs = crumbs
    .slice(2)
    .filter((crumb, index, deeper) => !(crumb.to === `/${slug}/boards` && index < deeper.length - 1));
  return {
    crumbs,
    titleParts: [boardTab, ...titleCrumbs.reverse().map((crumb) => crumb.label), workspaceLabel].filter(
      // "Runners · Runners": a console and its tab can share a word; the tab says it once.
      (part, index, parts): part is string => Boolean(part) && part !== parts[index - 1],
    ),
  };
}
