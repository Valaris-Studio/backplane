// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// Exercises the REAL hook against MSW-mocked /me + members + config (no
// vi.mock). It is the single source of truth every skill write surface keys
// on — the skills library and the board skill bindings — so the role x policy
// matrix is pinned here once instead of per component.
//
// The gate is fail-closed for members: the workspace policy is what widens
// their access, so an unreadable or unrecognised policy must never widen it.
// Admins and owners do not depend on the policy at all.

import { describe, expect, it } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { http, HttpResponse, server } from "@/test/msw-server";
import { useCanWriteSkills } from "../use-can-write-skills";

const SLUG = "acme";
const CALLER_EMAIL = "caller@valaris.dev";

function mockCaller(role: string | null) {
  server.use(
    http.get("/api/me", () =>
      HttpResponse.json({
        id: "u-caller",
        email: CALLER_EMAIL,
        name: "Casey Caller",
        avatar_url: null,
      }),
    ),
    http.get(`/api/workspaces/${SLUG}/members`, () =>
      HttpResponse.json(
        role === null
          ? []
          : [
              {
                user_id: "u-caller",
                email: CALLER_EMAIL,
                name: "Casey Caller",
                role,
                joined_at: "2026-03-01T00:00:00Z",
              },
            ],
      ),
    ),
  );
}

// `skillsPolicy: undefined` models a backend that predates the setting: the
// key is simply absent from the config payload.
function mockConfig(skillsPolicy: string | undefined) {
  server.use(
    http.get(`/api/workspaces/${SLUG}/config`, () =>
      HttpResponse.json({
        max_rework_attempts: 3,
        card_cooldown_hours: 1,
        commit_message_template: "",
        pr_description_template: "",
        pipeline_config: null,
        enforce_done_merge_gate: true,
        version: 1,
        ...(skillsPolicy === undefined ? {} : { skills_policy: skillsPolicy }),
      }),
    ),
  );
}

function mockConfigFailure() {
  server.use(
    http.get(`/api/workspaces/${SLUG}/config`, () =>
      HttpResponse.json({ detail: "boom" }, { status: 500 }),
    ),
  );
}

function renderCanWriteSkills() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  }
  return renderHook(() => useCanWriteSkills(SLUG), { wrapper: Wrapper });
}

async function settledCanWriteSkills() {
  const { result } = renderCanWriteSkills();
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  return result.current.canWriteSkills;
}

describe("useCanWriteSkills — reviewed policy (default)", () => {
  it.each(["owner", "admin"])("lets an %s write skills", async (role) => {
    mockCaller(role);
    mockConfig("reviewed");

    expect(await settledCanWriteSkills()).toBe(true);
  });

  it.each(["member", "viewer"])(
    "does not let a %s write skills",
    async (role) => {
      mockCaller(role);
      mockConfig("reviewed");

      expect(await settledCanWriteSkills()).toBe(false);
    },
  );
});

describe("useCanWriteSkills — trusted_team policy", () => {
  it.each(["owner", "admin", "member"])(
    "lets an %s write skills",
    async (role) => {
      mockCaller(role);
      mockConfig("trusted_team");

      expect(await settledCanWriteSkills()).toBe(true);
    },
  );

  it("never lets a viewer write skills", async () => {
    mockCaller("viewer");
    mockConfig("trusted_team");

    expect(await settledCanWriteSkills()).toBe(false);
  });

  it("does not let someone without a membership row write skills", async () => {
    mockCaller(null);
    mockConfig("trusted_team");

    expect(await settledCanWriteSkills()).toBe(false);
  });
});

describe("useCanWriteSkills — fail-closed policy resolution", () => {
  it("treats a config payload without skills_policy as reviewed", async () => {
    mockCaller("member");
    mockConfig(undefined);

    expect(await settledCanWriteSkills()).toBe(false);
  });

  it("treats an unrecognised policy value as reviewed", async () => {
    mockCaller("member");
    mockConfig("anything_goes");

    expect(await settledCanWriteSkills()).toBe(false);
  });

  it("keeps a member locked out when the config cannot be read", async () => {
    mockCaller("member");
    mockConfigFailure();

    expect(await settledCanWriteSkills()).toBe(false);
  });

  it("keeps an admin writing when the config cannot be read", async () => {
    mockCaller("admin");
    mockConfigFailure();

    expect(await settledCanWriteSkills()).toBe(true);
  });

  it("reports false, never true, while role and policy are still loading", async () => {
    mockCaller("member");
    mockConfig("trusted_team");

    const { result } = renderCanWriteSkills();

    // First render: nothing has resolved yet. A premature `true` would flash
    // write controls at a viewer before their role arrives.
    expect(result.current.isLoading).toBe(true);
    expect(result.current.canWriteSkills).toBe(false);

    await waitFor(() => expect(result.current.canWriteSkills).toBe(true));
    expect(result.current.isLoading).toBe(false);
  });
});
