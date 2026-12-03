// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { server, http, HttpResponse } from "@/test/msw-server";
import { isApiError } from "@/lib/api-error";
import { useSkills } from "@/features/skills/api/use-skills";
import * as skillImportApi from "@/features/skills/api/use-skill-import";

// The three mutations behind the import dialog:
//   useDiscoverSkills(slug)    POST /skills/import without a path: candidates
//   useImportSkill(slug)       POST /skills/import with a path: lands a draft
//   useDiscardSkillDraft(slug) DELETE /skills/{skill}/versions/{n}
// Read through the module namespace so a missing hook fails its own tests
// instead of breaking the file at import.
const SLUG = "acme";
const SKILLS_URL = "/api/workspaces/" + SLUG + "/skills";
const IMPORT_URL = SKILLS_URL + "/import";
const COMMIT = "e4bb5d960d87126ff3b3a8af1a104b7db67560ba";

type MutationHook = (slug: string) => {
  mutateAsync: (variables: Record<string, unknown>) => Promise<unknown>;
};
const hooks = skillImportApi as unknown as Record<string, MutationHook | undefined>;

function hookNamed(name: string): MutationHook {
  const hook = hooks[name];
  if (typeof hook !== "function") {
    throw new Error("use-skill-import.ts does not export " + name);
  }
  return hook;
}

const CANDIDATES = {
  commit: COMMIT,
  candidates: [
    {
      path: "skills/pdf-forms",
      name: "pdf-forms",
      description: "Fill and extract PDF forms.",
      files: 12,
      bytes: 151552,
      warning: null,
    },
  ],
  candidates_total: 1,
};

function receipt(status: "created" | "new_version" | "unchanged") {
  return {
    status,
    skill: { slug: "pdf-forms", name: "PDF Forms" },
    version: status === "created" ? 1 : 3,
    commit: COMMIT,
    tree_sha: "9c1f0e7d4b2a6c8e0f1a3b5d7e9f2c4a6b8d0e1f",
    files: 12,
    bytes: 151552,
    binary_files: 0,
    incomplete: false,
    excluded: [],
    license: { declared: null, files: [], repo_spdx: null },
    warnings: [],
    outbound_urls: [],
    outbound_urls_total: 0,
    shell_commands: [],
    shell_commands_total: 0,
    diff_from_version: status === "new_version" ? 2 : null,
  };
}

function errorBody(errorCode: string, detail: string, context: unknown = null) {
  return { detail, error_code: errorCode, error_params: {}, context };
}

function withoutNulls(body: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(body).filter(([, value]) => value !== null),
  );
}

function stubRoutes(
  importAnswer: { status: number; body: object },
  discardStatus = 204,
) {
  const observed = {
    importBodies: [] as Record<string, unknown>[],
    listFetches: 0,
    deletes: [] as string[],
  };
  server.use(
    http.get(SKILLS_URL, () => {
      observed.listFetches += 1;
      return HttpResponse.json({ skills: [], count: 0 });
    }),
    http.post(IMPORT_URL, async ({ request }) => {
      observed.importBodies.push(
        (await request.json()) as Record<string, unknown>,
      );
      return HttpResponse.json(importAnswer.body, { status: importAnswer.status });
    }),
    http.delete(SKILLS_URL + "/:skillSlug/versions/:n", ({ params }) => {
      observed.deletes.push(params.skillSlug + "@" + params.n);
      if (discardStatus === 204) return new HttpResponse(null, { status: 204 });
      return HttpResponse.json(
        discardStatus === 404
          ? errorBody("not_found", "Skill not found")
          : errorBody("skill_version_not_draft", "Only a draft can be discarded"),
        { status: discardStatus },
      );
    }),
  );
  return observed;
}

/** Mounts the hook beside the skills list, the query it has to keep fresh. */
async function mount(hookName: string, observed: { listFetches: number }) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false },
    },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const rendered = renderHook(
    () => ({ list: useSkills(SLUG), mutation: hookNamed(hookName)(SLUG) }),
    { wrapper },
  );
  await waitFor(() => expect(observed.listFetches).toBe(1));
  await waitFor(() => expect(rendered.result.current.list.isSuccess).toBe(true));
  return rendered.result;
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}

describe("useDiscoverSkills", () => {
  it("posts the source without a path and resolves with the candidates", async () => {
    const observed = stubRoutes({ status: 200, body: CANDIDATES });
    const result = await mount("useDiscoverSkills", observed);

    let answer: unknown;
    await act(async () => {
      answer = await result.current.mutation.mutateAsync({
        source: "anthropics/skills",
        ref: null,
      });
    });

    expect(answer).toEqual(CANDIDATES);
    expect(observed.importBodies.map(withoutNulls)).toEqual([
      { source: "anthropics/skills" },
    ]);
  });

  it("sends the ref of a pinned source", async () => {
    const observed = stubRoutes({ status: 200, body: CANDIDATES });
    const result = await mount("useDiscoverSkills", observed);

    await act(async () => {
      await result.current.mutation.mutateAsync({
        source: "acme-eng/playbooks",
        ref: "v2",
      });
    });

    expect(observed.importBodies.map(withoutNulls)).toEqual([
      { source: "acme-eng/playbooks", ref: "v2" },
    ]);
  });

  it("leaves the skills list alone: a listing writes nothing", async () => {
    const observed = stubRoutes({ status: 200, body: CANDIDATES });
    const result = await mount("useDiscoverSkills", observed);

    await act(async () => {
      await result.current.mutation.mutateAsync({ source: "anthropics/skills" });
    });
    await settle();

    expect(observed.listFetches).toBe(1);
  });

  it("rejects with the server's code and context", async () => {
    const observed = stubRoutes({
      status: 429,
      body: errorBody("import_rate_limited", "Too many imports in a short time; try again later", {
        retry_after_seconds: 40,
      }),
    });
    const result = await mount("useDiscoverSkills", observed);

    let failure: unknown;
    await act(async () => {
      failure = await result.current.mutation
        .mutateAsync({ source: "anthropics/skills" })
        .catch((error: unknown) => error);
    });

    expect(isApiError(failure)).toBe(true);
    expect(failure).toMatchObject({
      status: 429,
      errorCode: "import_rate_limited",
      context: { retry_after_seconds: 40 },
    });
  });
});

describe("useImportSkill", () => {
  it("posts the source and the path and resolves with the receipt", async () => {
    const observed = stubRoutes({ status: 201, body: receipt("created") });
    const result = await mount("useImportSkill", observed);

    let answer: unknown;
    await act(async () => {
      answer = await result.current.mutation.mutateAsync({
        source: "anthropics/skills",
        path: "skills/pdf-forms",
      });
    });

    expect(answer).toEqual(receipt("created"));
    expect(observed.importBodies.map(withoutNulls)).toEqual([
      { source: "anthropics/skills", path: "skills/pdf-forms" },
    ]);
  });

  it("sends the ref, a chosen slug and the files to leave out when given", async () => {
    const observed = stubRoutes({ status: 201, body: receipt("created") });
    const result = await mount("useImportSkill", observed);

    await act(async () => {
      await result.current.mutation.mutateAsync({
        source: "acme-eng/playbooks",
        ref: "v2",
        path: "skills/pdf-forms",
        slug: "pdf-forms-acme",
        exclude: ["assets/walkthrough.mp4", "notes/"],
      });
    });

    expect(observed.importBodies.map(withoutNulls)).toEqual([
      {
        source: "acme-eng/playbooks",
        ref: "v2",
        path: "skills/pdf-forms",
        slug: "pdf-forms-acme",
        exclude: ["assets/walkthrough.mp4", "notes/"],
      },
    ]);
  });

  it("imports a link to one skill with the link alone", async () => {
    const link = "https://github.com/anthropics/skills/tree/main/skills/pdf-forms";
    const observed = stubRoutes({ status: 201, body: receipt("created") });
    const result = await mount("useImportSkill", observed);

    await act(async () => {
      await result.current.mutation.mutateAsync({ source: link });
    });

    expect(observed.importBodies.map(withoutNulls)).toEqual([{ source: link }]);
  });

  it.each([["created" as const], ["new_version" as const]])(
    "refreshes the skills list after a %s landing",
    async (status) => {
      const observed = stubRoutes({ status: 201, body: receipt(status) });
      const result = await mount("useImportSkill", observed);

      await act(async () => {
        await result.current.mutation.mutateAsync({
          source: "anthropics/skills",
          path: "skills/pdf-forms",
        });
      });

      await waitFor(() => expect(observed.listFetches).toBe(2));
    },
  );

  it("rejects with the suggested slug when the slug is taken, and refreshes nothing", async () => {
    const observed = stubRoutes({
      status: 409,
      body: errorBody("slug_taken", "The slug pdf-forms is taken by another skill; pass a different slug", {
        suggested_slug: "pdf-forms-anthropics",
      }),
    });
    const result = await mount("useImportSkill", observed);

    let failure: unknown;
    await act(async () => {
      failure = await result.current.mutation
        .mutateAsync({ source: "anthropics/skills", path: "skills/pdf-forms" })
        .catch((error: unknown) => error);
    });
    await settle();

    expect(failure).toMatchObject({
      status: 409,
      errorCode: "slug_taken",
      context: { suggested_slug: "pdf-forms-anthropics" },
    });
    expect(observed.listFetches).toBe(1);
  });
});

describe("useDiscardSkillDraft", () => {
  it("deletes the draft version and refreshes the skills list", async () => {
    const observed = stubRoutes({ status: 200, body: CANDIDATES });
    const result = await mount("useDiscardSkillDraft", observed);

    await act(async () => {
      await result.current.mutation.mutateAsync({
        skillSlug: "pdf-forms",
        version: 1,
      });
    });

    expect(observed.deletes).toEqual(["pdf-forms@1"]);
    await waitFor(() => expect(observed.listFetches).toBe(2));
  });

  it("counts a skill that is already gone as discarded", async () => {
    const observed = stubRoutes({ status: 200, body: CANDIDATES }, 404);
    const result = await mount("useDiscardSkillDraft", observed);

    let outcome: unknown = "pending";
    await act(async () => {
      outcome = await result.current.mutation
        .mutateAsync({ skillSlug: "pdf-forms", version: 1 })
        .then(() => "discarded")
        .catch(() => "failed");
    });

    expect(outcome).toBe("discarded");
    await waitFor(() => expect(observed.listFetches).toBe(2));
  });

  it("rejects when the version is no longer a draft", async () => {
    const observed = stubRoutes({ status: 200, body: CANDIDATES }, 409);
    const result = await mount("useDiscardSkillDraft", observed);

    let failure: unknown;
    await act(async () => {
      failure = await result.current.mutation
        .mutateAsync({ skillSlug: "pdf-forms", version: 3 })
        .catch((error: unknown) => error);
    });

    expect(failure).toMatchObject({
      status: 409,
      errorCode: "skill_version_not_draft",
    });
    expect(observed.deletes).toEqual(["pdf-forms@3"]);
  });
});
