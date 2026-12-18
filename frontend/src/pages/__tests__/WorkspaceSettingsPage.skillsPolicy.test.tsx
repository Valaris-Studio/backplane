// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { Route, Routes } from "react-router-dom";
import {
  renderWithProviders,
  screen,
  waitFor,
  userEvent,
} from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";

// Workspace settings carries ONE select for the skills policy. Everyone who
// can open the page sees it with the stored value; only admins and owners can
// change it. Role is mocked with the house idiom; the policy is read and
// written through the real /config endpoints via MSW.
const adminState = { current: { role: null as string | null } };
vi.mock("@/hooks/useWorkspaceAdmin", () => ({
  useWorkspaceAdmin: () => ({
    role: adminState.current.role,
    isAdmin:
      adminState.current.role === "admin" ||
      adminState.current.role === "owner",
    isLoading: false,
    isError: false,
  }),
}));

// A failed save may surface as an error toast (the settings-page pattern used
// by NotificationPreferences) or as an inline role="alert"; both are accepted.
const toastMocks = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({
  toast: { success: toastMocks.success, error: toastMocks.error },
}));

import { WorkspaceSettingsPage } from "../WorkspaceSettingsPage";

const SLUG = "test-workspace";
const CONFIG_URL = `/api/workspaces/${SLUG}/config`;

// English copy, pinned against en.json by skillsPolicy.locales.test.ts.
// The select is named by the title followed by the level it shows.
const POLICY_SELECT_NAME = /^who can manage skills\b/i;
const REVIEWED_LABEL = "Admins and owners only";
const TRUSTED_TEAM_LABEL = "Members, admins and owners";
const READ_ONLY_HINT = "Only admins and owners can change this setting.";

type SkillsPolicy = "reviewed" | "trusted_team";
type PatchOutcome = "saved" | { status: number; errorCode: string };

function stubSettingsPage({
  storedPolicy,
  patchOutcome = "saved",
}: {
  storedPolicy: SkillsPolicy;
  patchOutcome?: PatchOutcome;
}) {
  const observed = { patchBodies: [] as Record<string, unknown>[] };
  let livePolicy = storedPolicy;

  function configJson() {
    return {
      max_rework_attempts: 3,
      card_cooldown_hours: 1,
      commit_message_template: "",
      pr_description_template: "",
      pipeline_config: null,
      enforce_done_merge_gate: true,
      version: 1,
      skills_policy: livePolicy,
    };
  }

  server.use(
    http.get("/api/workspaces", () => HttpResponse.json([])),
    http.get(`/api/workspaces/${SLUG}/git-connections`, () =>
      HttpResponse.json([]),
    ),
    http.get("/api/notifications/preferences", () =>
      HttpResponse.json({
        relevance_scope: "watching",
        category_overrides: {},
        muted: false,
        effective: {},
      }),
    ),
    http.get("/api/notifications/channels", () =>
      HttpResponse.json({ channels: ["in_app"] }),
    ),
    http.get(CONFIG_URL, () => HttpResponse.json(configJson())),
    http.patch(CONFIG_URL, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      observed.patchBodies.push(body);
      if (patchOutcome !== "saved") {
        // House error shape — what the axios interceptor turns into ApiError.
        return HttpResponse.json(
          {
            detail: "Skills policy change refused",
            error_code: patchOutcome.errorCode,
            error_params: {},
            context: null,
          },
          { status: patchOutcome.status },
        );
      }
      livePolicy = body.skills_policy as SkillsPolicy;
      return HttpResponse.json(configJson());
    }),
  );
  return observed;
}

function renderPage() {
  return renderWithProviders(
    <Routes>
      <Route path="/:slug/settings" element={<WorkspaceSettingsPage />} />
    </Routes>,
    { routerProps: { initialEntries: [`/${SLUG}/settings`] } },
  );
}

// The control may be the house Select (a button trigger with a listbox popup)
// or a native select (role=combobox) — pin the accessible name, not the widget.
function queryPolicySelect() {
  return (
    screen.queryByRole("button", { name: POLICY_SELECT_NAME }) ??
    screen.queryByRole("combobox", { name: POLICY_SELECT_NAME })
  );
}

function expectSelectShows(select: HTMLElement, label: string) {
  if (select instanceof HTMLSelectElement) {
    expect(select).toHaveDisplayValue(label);
  } else {
    expect(select).toHaveTextContent(label);
  }
}

async function findPolicySelectShowing(label: string) {
  return waitFor(() => {
    const select = queryPolicySelect();
    expect(select).toBeInTheDocument();
    expectSelectShows(select!, label);
    return select!;
  });
}

async function choosePolicy(
  user: ReturnType<typeof userEvent.setup>,
  select: HTMLElement,
  label: string,
) {
  if (select instanceof HTMLSelectElement) {
    await user.selectOptions(select, label);
    return;
  }
  await user.click(select);
  await user.click(await screen.findByRole("option", { name: label }));
}

function errorSurfaced(alertCountBeforeSave: number) {
  return (
    toastMocks.error.mock.calls.length > 0 ||
    screen.queryAllByRole("alert").length > alertCountBeforeSave
  );
}

beforeEach(() => {
  adminState.current.role = "admin";
  toastMocks.success.mockClear();
  toastMocks.error.mockClear();
});

describe("Workspace settings — skills policy select", () => {
  it("shows an admin the stored `reviewed` policy in an editable select", async () => {
    stubSettingsPage({ storedPolicy: "reviewed" });
    renderPage();

    expect(await findPolicySelectShowing(REVIEWED_LABEL)).toBeEnabled();
  });

  it("shows the stored `trusted_team` policy", async () => {
    stubSettingsPage({ storedPolicy: "trusted_team" });
    renderPage();

    expect(await findPolicySelectShowing(TRUSTED_TEAM_LABEL)).toBeEnabled();
  });

  it("offers exactly the two policies", async () => {
    stubSettingsPage({ storedPolicy: "reviewed" });
    const user = userEvent.setup();
    renderPage();

    const select = await findPolicySelectShowing(REVIEWED_LABEL);
    if (!(select instanceof HTMLSelectElement)) await user.click(select);

    const offered = screen
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(offered).toEqual(
      expect.arrayContaining([REVIEWED_LABEL, TRUSTED_TEAM_LABEL]),
    );
    expect(
      offered.filter(
        (label) => label === REVIEWED_LABEL || label === TRUSTED_TEAM_LABEL,
      ),
    ).toHaveLength(2);
  });

  it.each(["admin", "owner"])(
    "lets an %s switch to trusted_team: PATCHes skills_policy and shows the new value",
    async (role) => {
      adminState.current.role = role;
      const observed = stubSettingsPage({ storedPolicy: "reviewed" });
      const user = userEvent.setup();
      renderPage();

      await choosePolicy(
        user,
        await findPolicySelectShowing(REVIEWED_LABEL),
        TRUSTED_TEAM_LABEL,
      );

      await waitFor(() => expect(observed.patchBodies).toHaveLength(1));
      expect(observed.patchBodies[0]).toMatchObject({
        skills_policy: "trusted_team",
      });
      await findPolicySelectShowing(TRUSTED_TEAM_LABEL);
      expect(toastMocks.error).not.toHaveBeenCalled();
    },
  );

  it("switching back PATCHes skills_policy: reviewed", async () => {
    const observed = stubSettingsPage({ storedPolicy: "trusted_team" });
    const user = userEvent.setup();
    renderPage();

    await choosePolicy(
      user,
      await findPolicySelectShowing(TRUSTED_TEAM_LABEL),
      REVIEWED_LABEL,
    );

    await waitFor(() => expect(observed.patchBodies).toHaveLength(1));
    expect(observed.patchBodies[0]).toMatchObject({ skills_policy: "reviewed" });
    await findPolicySelectShowing(REVIEWED_LABEL);
  });

  // The config PATCH is shared with the pipeline editor. A policy save that
  // echoed the whole config would overwrite a concurrent pipeline edit.
  it("sends only the policy, never the pipeline or template fields", async () => {
    const observed = stubSettingsPage({ storedPolicy: "reviewed" });
    const user = userEvent.setup();
    renderPage();

    await choosePolicy(
      user,
      await findPolicySelectShowing(REVIEWED_LABEL),
      TRUSTED_TEAM_LABEL,
    );

    await waitFor(() => expect(observed.patchBodies).toHaveLength(1));
    const sentBody = observed.patchBodies[0]!;
    for (const unrelatedField of [
      "pipeline_config",
      "max_rework_attempts",
      "card_cooldown_hours",
      "commit_message_template",
      "pr_description_template",
      "enforce_done_merge_gate",
    ]) {
      expect(sentBody).not.toHaveProperty(unrelatedField);
    }
  });

  it("does not PATCH when the stored value is chosen again", async () => {
    const observed = stubSettingsPage({ storedPolicy: "reviewed" });
    const user = userEvent.setup();
    renderPage();

    await choosePolicy(
      user,
      await findPolicySelectShowing(REVIEWED_LABEL),
      REVIEWED_LABEL,
    );

    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(observed.patchBodies).toEqual([]);
  });
});

describe("Workspace settings — skills policy is read-only below admin", () => {
  it.each(["member", "viewer"])(
    "shows a %s the stored value in a disabled select with the reason",
    async (role) => {
      adminState.current.role = role;
      const observed = stubSettingsPage({ storedPolicy: "trusted_team" });
      renderPage();

      expect(await findPolicySelectShowing(TRUSTED_TEAM_LABEL)).toBeDisabled();
      expect(screen.getByText(READ_ONLY_HINT)).toBeInTheDocument();
      expect(observed.patchBodies).toEqual([]);
    },
  );

  it("does not show the read-only reason to an admin", async () => {
    stubSettingsPage({ storedPolicy: "reviewed" });
    renderPage();

    await findPolicySelectShowing(REVIEWED_LABEL);
    expect(screen.queryByText(READ_ONLY_HINT)).not.toBeInTheDocument();
  });
});

describe("Workspace settings — skills policy save failures", () => {
  it.each([
    // What the backend answers when the change arrives on an API key.
    { name: "403", outcome: { status: 403, errorCode: "FORBIDDEN" } },
    { name: "500", outcome: { status: 500, errorCode: "INTERNAL_ERROR" } },
  ])(
    "surfaces a $name and returns the select to the stored value",
    async ({ outcome }) => {
      const observed = stubSettingsPage({
        storedPolicy: "reviewed",
        patchOutcome: outcome,
      });
      const user = userEvent.setup();
      renderPage();

      const select = await findPolicySelectShowing(REVIEWED_LABEL);
      const alertCountBeforeSave = screen.queryAllByRole("alert").length;
      await choosePolicy(user, select, TRUSTED_TEAM_LABEL);

      await waitFor(() => expect(observed.patchBodies).toHaveLength(1));
      await waitFor(() =>
        expect(errorSurfaced(alertCountBeforeSave)).toBe(true),
      );
      await findPolicySelectShowing(REVIEWED_LABEL);
      expect(toastMocks.success).not.toHaveBeenCalled();
      // Still editable: the admin can try again.
      expect(queryPolicySelect()).toBeEnabled();
    },
  );
});
