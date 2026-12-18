// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { SectionPage } from "../shell/SectionPage";
import { ImportantNote } from "../callouts";

export function GettingStartedCreatingYourFirstWorkspace() {
  return (
    <SectionPage title="Creating Your First Workspace" eyebrow="Getting Started">
      <p>
        After login, the Workspaces page lists every workspace you can access.
        If the list is empty, choose Create workspace. Otherwise, use the plus
        button (New workspace) beside the heading. Select a workspace
        name to enter, its pending question count to open the
        Resolution center for that workspace, or the rest of the row
        to preview its summary. The language switcher offers English,
        Spanish, and Brazilian Portuguese.
      </p>

      <h2 id="create">Name and slug</h2>
      <p>
        The create dialog asks for a human-readable name and a URL slug. Keep
        the slug short, lowercase, and hyphenated because it appears in routes
        such as /acme-ops/boards, /acme-ops/runner, and /acme-ops/settings.
      </p>
      <ImportantNote title="The workspace slug is immutable">
        Workspace updates can change the display name, but the current API has
        no slug rename operation. Links, webhooks, and runner scope depend on
        that identifier, so choose it as a permanent value.
      </ImportantNote>

      <h2 id="roles">The creator becomes an owner</h2>
      <p>
        The creating account is added as the first owner. Workspace roles are
        owner, admin, member, and viewer, ordered from highest to lowest
        authority. Owners and admins perform workspace management; only an
        owner can grant or manage the owner role. Viewers are read-only.
      </p>
      <p>
        Add people later from /&#123;slug&#125;/members. Give each person the
        least privilege they need, and keep at least one reachable owner
        account for membership and destructive workspace decisions.
      </p>

      <h2 id="dashboard">The first workspace dashboard</h2>
      <p>
        Successful creation routes to /&#123;slug&#125;. The welcome checklist
        guides you through creating a board, adding a project definition and
        notes, inviting the team, opening a channel, and connecting git. The
        runner link appears separately when the workspace is ready for
        automation.
      </p>
      <p>
        For a personal evaluation, create the board next. For a team pilot,
        add collaborators early so the board, notes, and decisions are shared
        from the start.
      </p>
      <p>
        Once activity exists, the dashboard shows an activity trend panel:
        stacked bars per day for the last 7 or 30 days, or per week for the
        last 90, drawn from zero and counted in your own time zone. Color the
        bars by type of activity or by person, with agents shown apart from
        people, and narrow them with the people, type, and board filters or by
        selecting a series in the legend. Hover or tap a bar for its breakdown
        and a link to History up to the end of that day (the board's own
        History when a board filter is set); the same readout is
        keyboard-reachable (focus the chart, then arrow keys, Home, End; Enter
        pins it, Escape dismisses) and announced to screen readers. Show as
        table lists the same numbers as a table.
      </p>
    </SectionPage>
  );
}
