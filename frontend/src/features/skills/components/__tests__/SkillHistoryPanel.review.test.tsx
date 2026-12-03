// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import {
  renderWithProviders,
  screen,
  userEvent,
  waitFor,
  within,
} from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";
import { SkillHistoryPanel } from "@/features/skills/components/SkillHistoryPanel";

// Review of the skills frontend, M2 follow-up: "the first version is 1" was
// assumed in the history too. A discarded number is never handed out again,
// and a slug whose only draft was discarded is taken over at the next number,
// so a skill's history can skip numbers and start above 1. "View changes"
// compares a version with the version before it IN THE HISTORY, and the
// oldest version there is the first one, whatever its number.
const SLUG = "acme";
const SKILL_SLUG = "pdf-forms";
const SKILL_URL = "/api/workspaces/" + SLUG + "/skills/" + SKILL_SLUG;
const FIRST_VERSION =
  "This is the first version. There is no earlier version to compare it with.";

function versionRow(version: number, status: string) {
  return {
    id: "ver-" + version,
    version,
    status,
    content_hash: "hash-" + version,
    created_at: "2026-11-2" + version + "T10:00:00Z",
    created_by_user_id: "user-ada",
    created_by_agent_id: null,
    approval_id: null,
    base_version: null,
    reason: null,
    provenance: {
      user_id: "user-ada",
      user_name: "Ada Lovelace",
      agent_id: null,
      agent_name: null,
      credential_id: null,
      authentication_method: "session",
      restored_from_version: null,
    },
    source_board_id: null,
    source_card_id: null,
    source_execution_id: null,
    delegation_id: null,
    lint_warnings: null,
  };
}

function stubHistory(items: ReturnType<typeof versionRow>[]) {
  const diffRequests: string[] = [];
  server.use(
    http.get(SKILL_URL + "/versions", () =>
      HttpResponse.json({ items, next_before_version: null }),
    ),
    http.get(SKILL_URL + "/diff", ({ request }) => {
      const query = new URL(request.url).searchParams;
      const from = Number(query.get("from_version"));
      const to = Number(query.get("to_version"));
      diffRequests.push(from + "->" + to);
      if (!items.some((item) => item.version === from)) {
        return HttpResponse.json(
          { detail: "Version not found", error_code: "not_found", error_params: {}, context: null },
          { status: 404 },
        );
      }
      return HttpResponse.json({
        from_version: from,
        to_version: to,
        files: [
          { path: "SKILL.md", change: "modified", before: "old\n", after: "new\n" },
        ],
      });
    }),
  );
  return { diffRequests };
}

function renderPanel(latestPublishedVersion: number | null) {
  renderWithProviders(
    <SkillHistoryPanel
      slug={SLUG}
      skillSlug={SKILL_SLUG}
      latestPublishedVersion={latestPublishedVersion}
      canWriteSkills
    />,
  );
  return userEvent.setup();
}

async function openChanges(user: ReturnType<typeof userEvent.setup>, version: number) {
  const row = within(await screen.findByTestId("skill-version-row-" + version));
  await user.click(row.getByRole("button", { name: "View changes" }));
  return within(await screen.findByTestId("skill-version-diff"));
}

describe("SkillHistoryPanel review: numbers the history skips", () => {
  it("compares a version with the one before it in the history, not with a discarded number", async () => {
    // Version 1 published, draft 2 discarded, draft 3 made after it.
    const { diffRequests } = stubHistory([
      versionRow(3, "draft"),
      versionRow(1, "published"),
    ]);
    const user = renderPanel(1);

    const diff = await openChanges(user, 3);

    expect(await diff.findByText("Compared with version 1")).toBeInTheDocument();
    await waitFor(() => expect(diffRequests).toEqual(["1->3"]));
    expect(diff.queryByText("Changes could not be loaded. Try again.")).not.toBeInTheDocument();
  });

  it("calls the oldest version of a taken-over skill its first, and asks for no diff", async () => {
    // The slug's only draft (version 1) was discarded; the next import took
    // the skill over as version 2.
    const { diffRequests } = stubHistory([versionRow(2, "draft")]);
    const user = renderPanel(null);

    const diff = await openChanges(user, 2);

    expect(await diff.findByText(FIRST_VERSION)).toBeInTheDocument();
    expect(diff.queryByText(/Compared with version/)).not.toBeInTheDocument();
    expect(diffRequests).toEqual([]);
  });

  it("still compares neighbours when no number was skipped", async () => {
    // PIN.
    const { diffRequests } = stubHistory([
      versionRow(2, "draft"),
      versionRow(1, "published"),
    ]);
    const user = renderPanel(1);

    const diff = await openChanges(user, 2);

    expect(await diff.findByText("Compared with version 1")).toBeInTheDocument();
    await waitFor(() => expect(diffRequests).toEqual(["1->2"]));
  });
});
