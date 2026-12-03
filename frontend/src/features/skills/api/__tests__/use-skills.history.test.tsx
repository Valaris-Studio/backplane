// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { server, http, HttpResponse } from "@/test/msw-server";
import { skillKeys } from "@/lib/query-keys";
import * as skillsApi from "@/features/skills/api/use-skills";

const SLUG = "acme";
const SKILL_SLUG = "deploy-runbook";
const SKILL_URL = "/api/workspaces/" + SLUG + "/skills/" + SKILL_SLUG;

type KeyFactory = (...args: (string | number)[]) => readonly unknown[];
const keys = skillKeys as unknown as Record<string, KeyFactory | undefined>;
const hooks = skillsApi as unknown as Record<string, unknown>;

function startsWith(key: readonly unknown[], prefix: readonly unknown[]) {
  return prefix.every(
    (segment, index) => JSON.stringify(key[index]) === JSON.stringify(segment),
  );
}

function versionRead(version: number) {
  return {
    id: "ver-" + version,
    version,
    status: "published",
    content_hash: "hash-" + version,
    created_at: "2026-09-0" + version + "T10:00:00Z",
    reason: null,
    provenance: null,
    lint_warnings: [],
  };
}

function createClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false },
    },
  });
}

function wrapperFor(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

describe("skillKeys: history and diff", () => {
  it("has a version history key and a diff key", () => {
    expect(typeof keys.versionHistory).toBe("function");
    expect(typeof keys.diff).toBe("function");
  });

  // Publishing, archiving and creating a version already invalidate
  // skillKeys.detail: nesting under it means an open History section refreshes
  // on those too, with no extra invalidation at each callsite.
  it("nests both under the skill's detail key so one invalidation refreshes them", () => {
    const detail = skillKeys.detail(SLUG, SKILL_SLUG);

    expect(startsWith(keys.versionHistory!(SLUG, SKILL_SLUG), detail)).toBe(true);
    expect(startsWith(keys.diff!(SLUG, SKILL_SLUG, 1, 2), detail)).toBe(true);
  });

  it("keeps history, diff and single-version entries apart", () => {
    const history = keys.versionHistory!(SLUG, SKILL_SLUG);
    const diff = keys.diff!(SLUG, SKILL_SLUG, 1, 2);
    const anyVersion = skillKeys.version(SLUG, SKILL_SLUG, 1);

    // Prefix-invalidating one single version must not match the listing, and
    // the listing must not be mistaken for version N's files.
    expect(startsWith(history, anyVersion)).toBe(false);
    expect(startsWith(anyVersion, history)).toBe(false);
    expect(startsWith(diff, history)).toBe(false);
    expect(startsWith(history, diff)).toBe(false);
  });

  it("gives each compared pair its own diff entry, direction included", () => {
    const forward = JSON.stringify(keys.diff!(SLUG, SKILL_SLUG, 1, 2));

    expect(JSON.stringify(keys.diff!(SLUG, SKILL_SLUG, 2, 3))).not.toBe(forward);
    expect(JSON.stringify(keys.diff!(SLUG, SKILL_SLUG, 2, 1))).not.toBe(forward);
    expect(JSON.stringify(keys.diff!(SLUG, "other-skill", 1, 2))).not.toBe(forward);
    expect(JSON.stringify(keys.diff!("other-ws", SKILL_SLUG, 1, 2))).not.toBe(
      forward,
    );
  });
});

describe("use-skills: history hooks", () => {
  it.each(["useSkillVersionHistory", "useSkillVersionDiff", "useRestoreSkillVersion"])(
    "exports %s",
    (name) => {
      expect(typeof hooks[name], name + " should be an exported hook").toBe(
        "function",
      );
    },
  );

  function renderRestore(client: QueryClient) {
    const useRestoreSkillVersion = hooks.useRestoreSkillVersion as (
      slug: string,
    ) => {
      mutateAsync: (input: {
        skillSlug: string;
        version: number;
        reason?: string;
      }) => Promise<{ version: { version: number }; restored: boolean }>;
    };
    return renderHook(() => useRestoreSkillVersion(SLUG), {
      wrapper: wrapperFor(client),
    });
  }

  // 201 and 200 carry the same body shape: only the status tells a restore
  // apart from "nothing needed doing", so the hook must surface it.
  it.each([
    { status: 201, restored: true, returned: 4 },
    { status: 200, restored: false, returned: 3 },
  ])(
    "useRestoreSkillVersion reports restored=$restored for a $status",
    async ({ status, restored, returned }) => {
      server.use(
        http.post(SKILL_URL + "/versions/1/restore", () =>
          HttpResponse.json(versionRead(returned), { status }),
        ),
      );
      const { result } = renderRestore(createClient());

      let outcome: { version: { version: number }; restored: boolean } | null =
        null;
      await act(async () => {
        outcome = await result.current.mutateAsync({
          skillSlug: SKILL_SLUG,
          version: 1,
        });
      });

      expect(outcome!.restored).toBe(restored);
      expect(outcome!.version.version).toBe(returned);
    },
  );

  it("useRestoreSkillVersion refreshes the library list, the skill detail and its history after a restore", async () => {
    server.use(
      http.post(SKILL_URL + "/versions/1/restore", () =>
        HttpResponse.json(versionRead(4), { status: 201 }),
      ),
    );
    const client = createClient();
    const cached = [
      skillKeys.all(SLUG),
      skillKeys.detail(SLUG, SKILL_SLUG),
      keys.versionHistory!(SLUG, SKILL_SLUG),
    ];
    for (const key of cached) client.setQueryData(key, { seeded: true });
    // Another workspace's library is none of this restore's business.
    client.setQueryData(skillKeys.all("other-ws"), { seeded: true });
    const { result } = renderRestore(client);

    await act(async () => {
      await result.current.mutateAsync({ skillSlug: SKILL_SLUG, version: 1 });
    });

    await waitFor(() => {
      for (const key of cached) {
        expect(
          client.getQueryState(key)?.isInvalidated,
          JSON.stringify(key) + " should be invalidated",
        ).toBe(true);
      }
    });
    expect(client.getQueryState(skillKeys.all("other-ws"))?.isInvalidated).toBe(
      false,
    );
  });

  it("useRestoreSkillVersion rejects on a refusal so the caller can show it", async () => {
    server.use(
      http.post(SKILL_URL + "/versions/1/restore", () =>
        HttpResponse.json(
          { detail: "Only a published version can be restored" },
          { status: 422 },
        ),
      ),
    );
    const { result } = renderRestore(createClient());

    let failure: unknown = null;
    await act(async () => {
      try {
        await result.current.mutateAsync({ skillSlug: SKILL_SLUG, version: 1 });
      } catch (error) {
        failure = error;
      }
    });

    expect(failure).not.toBeNull();
    expect((failure as { status?: number }).status).toBe(422);
  });
});
