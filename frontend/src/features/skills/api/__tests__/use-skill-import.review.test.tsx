// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { server, http, HttpResponse } from "@/test/msw-server";
import {
  useBoardSkillBindings,
  useBoardSkills,
} from "@/features/skills/api/use-skills";
import { useDiscardSkillDraft } from "@/features/skills/api/use-skill-import";

// Review of the skills frontend, L4. Discarding the only draft of a skill
// empties it, and the backend deletes its board bindings at once. The board
// settings read those bindings from their own caches (`board-skills`,
// `board-skill-bindings`), which no library write touches: a discard must
// refresh them, or a board shows a binding that no longer exists until the
// cache goes stale. The page cannot tell an emptying discard from any other
// (both answer 204), so every discard refreshes them.
const SLUG = "acme";
const BOARD_ID = "board-1";
const BOARD_SKILLS_URL = "/api/workspaces/" + SLUG + "/boards/" + BOARD_ID + "/skills";

function stubRoutes() {
  const observed = { effectiveFetches: 0, bindingFetches: 0, deletes: [] as string[] };
  server.use(
    http.get(BOARD_SKILLS_URL, () => {
      observed.effectiveFetches += 1;
      return HttpResponse.json({ skills: [], count: 0 });
    }),
    http.get(BOARD_SKILLS_URL + "/bindings", () => {
      observed.bindingFetches += 1;
      return HttpResponse.json({ bindings: [], count: 0 });
    }),
    http.delete(
      "/api/workspaces/" + SLUG + "/skills/:skillSlug/versions/:n",
      ({ params }) => {
        observed.deletes.push(params.skillSlug + "@" + params.n);
        return new HttpResponse(null, { status: 204 });
      },
    ),
  );
  return observed;
}

async function mount(observed: ReturnType<typeof stubRoutes>) {
  const client = new QueryClient({
    defaultOptions: {
      // As the app runs: a cache younger than this is not refetched on mount.
      queries: { retry: false, gcTime: Infinity, staleTime: 30_000 },
      mutations: { retry: false },
    },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const rendered = renderHook(
    () => ({
      effective: useBoardSkills(SLUG, BOARD_ID),
      bindings: useBoardSkillBindings(SLUG, BOARD_ID),
      discard: useDiscardSkillDraft(SLUG),
    }),
    { wrapper },
  );
  await waitFor(() => expect(rendered.result.current.effective.isSuccess).toBe(true));
  await waitFor(() => expect(rendered.result.current.bindings.isSuccess).toBe(true));
  expect(observed.effectiveFetches).toBe(1);
  expect(observed.bindingFetches).toBe(1);
  return rendered.result;
}

describe("useDiscardSkillDraft review: board bindings", () => {
  it("refreshes a board's skills and its bindings after a discard", async () => {
    const observed = stubRoutes();
    const result = await mount(observed);

    await act(async () => {
      await result.current.discard.mutateAsync({ skillSlug: "pdf-forms", version: 1 });
    });

    expect(observed.deletes).toEqual(["pdf-forms@1"]);
    await waitFor(() => expect(observed.effectiveFetches).toBe(2));
    await waitFor(() => expect(observed.bindingFetches).toBe(2));
  });
});
