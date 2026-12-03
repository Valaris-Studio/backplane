// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { Route, Routes } from "react-router-dom";
import {
  renderWithProviders,
  screen,
  waitFor,
  within,
  userEvent,
} from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";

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

import { SkillsLibrary } from "@/features/skills/components/SkillsLibrary";
import { versionHistoryHandler } from "./skill-version-history";

const SLUG = "acme";
const SKILL_SLUG = "brand-kit";
const SKILLS_URL = "/api/workspaces/" + SLUG + "/skills";
const SKILL_URL = SKILLS_URL + "/" + SKILL_SLUG;
const CATALOG_URL = "/api/workspaces/" + SLUG + "/skill-catalog";
const APPROVALS_URL = "/api/workspaces/" + SLUG + "/approvals";
const CONFIG_URL = "/api/workspaces/" + SLUG + "/config";

const LOGO_SHA = "a".repeat(64);
const FONT_SHA = "b".repeat(64);
const TOOL_SHA = "c".repeat(64);
const TEXT_SHA = "d".repeat(64);

const LOGO_PATH = "assets/logo.png";
// A space and a "#" on purpose: an unencoded "#" would cut the URL short and
// download the wrong thing.
const FONT_PATH = "assets/fonts/Inter Bold #1.ttf";
const FONT_PATH_ENCODED = "assets/fonts/Inter%20Bold%20%231.ttf";
const TOOL_PATH = "bin/tool";

interface FileFixture {
  path: string;
  content: string | null;
  sha256: string;
  size: number;
  executable: boolean;
  binary: boolean;
}

function textFile(path: string, content: string): FileFixture {
  return {
    path,
    content,
    sha256: TEXT_SHA,
    size: content.length,
    executable: false,
    binary: false,
  };
}

function binaryFile(
  path: string,
  sha256: string,
  size: number,
  executable = false,
): FileFixture {
  return { path, content: null, sha256, size, executable, binary: true };
}

const BINARY_FILES = [
  binaryFile(LOGO_PATH, LOGO_SHA, 2048),
  binaryFile(FONT_PATH, FONT_SHA, 1536),
  binaryFile(TOOL_PATH, TOOL_SHA, 512, true),
];

// Version 3 (draft) is the latest by number and the editor's source; version 2
// is the latest published one and what the viewer shows.
const VERSION_FILES: Record<number, FileFixture[]> = {
  3: [
    textFile("SKILL.md", "Draft body v3 of the brand kit"),
    textFile("references/palette.md", "Use the teal accent"),
    ...BINARY_FILES,
  ],
  2: [textFile("SKILL.md", "Published body v2 of the brand kit"), ...BINARY_FILES],
  1: [textFile("SKILL.md", "Published body v1 of the brand kit")],
};

const BRAND_KIT = {
  id: "skill-1",
  slug: SKILL_SLUG,
  name: "Brand Kit",
  description: "Logos, fonts and how to use them",
  latest_published_version: 2,
  origin: null,
  updated_at: "2026-11-20T10:00:00Z",
  archived_at: null,
  toolsets: [],
};

function versionMeta(version: number, status: string) {
  return {
    version,
    status,
    content_hash: "hash-" + version,
    created_at: "2026-11-1" + version + "T10:00:00Z",
    base_version: version > 1 ? version - 1 : null,
    reason: null,
    provenance: null,
    lint_warnings: null,
  };
}

const VERSIONS = [
  versionMeta(3, "draft"),
  versionMeta(2, "published"),
  versionMeta(1, "published"),
];

/**
 * `strictBinaryParam` answers like the real backend: a version with binary
 * files is a 409 unless the request says `binary=manifest`. Off by default so
 * each test fails for its own behaviour, not for the missing parameter.
 */
function stubLibrary({ strictBinaryParam = false } = {}) {
  const observed = {
    versionDetailRequests: [] as { version: number; binary: string | null }[],
    versionPosts: [] as { files: Record<string, unknown>[] }[],
    downloadRequests: [] as string[],
  };
  server.use(
    http.get(CONFIG_URL, () => HttpResponse.json({ skills_policy: "admins" })),
    http.get(SKILLS_URL, () =>
      HttpResponse.json({ skills: [BRAND_KIT], count: 1 }),
    ),
    http.get(SKILL_URL, () =>
      HttpResponse.json({ ...BRAND_KIT, versions: VERSIONS, lint_warnings: [] }),
    ),
    versionHistoryHandler(SKILLS_URL, () => VERSIONS),
    http.get(SKILL_URL + "/diff", ({ request }) => {
      const params = new URL(request.url).searchParams;
      return HttpResponse.json({
        from_version: Number(params.get("from_version")),
        to_version: Number(params.get("to_version")),
        files: [],
      });
    }),
    http.get(SKILL_URL + "/versions/:n", ({ params, request }) => {
      const version = Number(params.n);
      const binary = new URL(request.url).searchParams.get("binary");
      observed.versionDetailRequests.push({ version, binary });
      const files = VERSION_FILES[version] ?? [];
      if (
        strictBinaryParam &&
        binary !== "manifest" &&
        files.some((file) => file.binary)
      ) {
        return HttpResponse.json(
          {
            detail: "This skill version has binary files. Update the client.",
            error_code: "binary_files_need_newer_client",
            error_params: {},
            context: null,
          },
          { status: 409 },
        );
      }
      return HttpResponse.json({
        version,
        status: VERSIONS.find((v) => v.version === version)?.status ?? "draft",
        content_hash: "hash-" + version,
        files,
        toolsets: [],
      });
    }),
    http.get(SKILL_URL + "/versions/:n/export", ({ request }) => {
      observed.downloadRequests.push(new URL(request.url).pathname);
      return new HttpResponse(null, { status: 200 });
    }),
    http.get(SKILL_URL + "/versions/:n/files/*", ({ request }) => {
      observed.downloadRequests.push(new URL(request.url).pathname);
      return new HttpResponse(null, { status: 200 });
    }),
    http.post(SKILL_URL + "/versions", async ({ request }) => {
      observed.versionPosts.push(
        (await request.json()) as { files: Record<string, unknown>[] },
      );
      return HttpResponse.json(
        { id: "ver-4", ...versionMeta(4, "draft") },
        { status: 201 },
      );
    }),
    http.get(CATALOG_URL, () => HttpResponse.json({ entries: [] })),
    http.get(APPROVALS_URL, () => HttpResponse.json([])),
  );
  return observed;
}

function renderLibrary() {
  return renderWithProviders(
    <Routes>
      <Route path="/:slug/skills" element={<SkillsLibrary />} />
    </Routes>,
    { routerProps: { initialEntries: ["/" + SLUG + "/skills"] } },
  );
}

async function selectBrandKit(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByText("Brand Kit"));
  await screen.findByText("Version 3");
}

async function findViewerBinaryRow(path: string) {
  const list = await screen.findByRole("list", { name: /binary files/i });
  const row = within(list)
    .getAllByRole("listitem")
    .find((item) => item.textContent?.includes(path));
  expect(row, "no binary file row for " + path).toBeDefined();
  return within(row!);
}

async function openNewVersionDialog(user: ReturnType<typeof userEvent.setup>) {
  await selectBrandKit(user);
  await user.click(screen.getByRole("button", { name: /new version/i }));
  const dialog = within(await screen.findByRole("dialog"));
  await dialog.findByDisplayValue(/Draft body v3 of the brand kit/);
  return dialog;
}

function editorBinaryRow(dialog: ReturnType<typeof within>, path: string) {
  const list = dialog.getByRole("list", { name: /binary files/i });
  const row = within(list)
    .getAllByRole("listitem")
    .find((item) => item.textContent?.includes(path));
  expect(row, "no binary file row for " + path).toBeDefined();
  return within(row!);
}

// The href may be absolute when VITE_API_URL is set; only the path is pinned.
function hrefPath(link: HTMLElement) {
  return new URL(link.getAttribute("href") ?? "", "http://localhost").pathname;
}

async function submitNewVersion(
  dialog: ReturnType<typeof within>,
  user: ReturnType<typeof userEvent.setup>,
  observed: ReturnType<typeof stubLibrary>,
) {
  await user.click(dialog.getByRole("button", { name: /save draft/i }));
  await waitFor(() => expect(observed.versionPosts).toHaveLength(1));
  const files = observed.versionPosts[0]!.files;
  return (path: string) => files.find((file) => file.path === path);
}

beforeEach(() => {
  adminState.current.role = "admin";
});

describe("SkillsLibrary binary files: version reads ask for the manifest", () => {
  it("asks for binary=manifest when the viewer loads the published version", async () => {
    const observed = stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    await selectBrandKit(user);
    await screen.findByText("Published body v2 of the brand kit");

    expect(observed.versionDetailRequests).toContainEqual({
      version: 2,
      binary: "manifest",
    });
  });

  it("asks for binary=manifest when the editor loads the version it starts from", async () => {
    const observed = stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    await openNewVersionDialog(user);

    expect(observed.versionDetailRequests).toContainEqual({
      version: 3,
      binary: "manifest",
    });
  });

  it("never reads a version without binary=manifest across viewer, changes, restore and editor", async () => {
    const observed = stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    await selectBrandKit(user);
    await screen.findByText("Published body v2 of the brand kit");
    const olderRow = within(await screen.findByTestId("skill-version-row-1"));
    await user.click(
      within(await screen.findByTestId("skill-version-row-2")).getByRole(
        "button",
        { name: /view changes/i },
      ),
    );
    await screen.findByTestId("skill-version-diff");
    await user.click(olderRow.getByRole("button", { name: /^restore$/i }));
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: /cancel/i,
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: /new version/i }));
    await screen.findByDisplayValue(/Draft body v3 of the brand kit/);

    expect(observed.versionDetailRequests.length).toBeGreaterThanOrEqual(2);
    expect(
      observed.versionDetailRequests.filter(
        (request) => request.binary !== "manifest",
      ),
    ).toEqual([]);
  });

  it("still renders SKILL.md for a version with binary files against a backend that refuses manifest-less reads", async () => {
    stubLibrary({ strictBinaryParam: true });
    const user = userEvent.setup();
    renderLibrary();

    await selectBrandKit(user);

    expect(
      await screen.findByText("Published body v2 of the brand kit"),
    ).toBeInTheDocument();
  });

  it("opens the editor on a version with binary files against a backend that refuses manifest-less reads", async () => {
    stubLibrary({ strictBinaryParam: true });
    const user = userEvent.setup();
    renderLibrary();

    await selectBrandKit(user);
    await user.click(screen.getByRole("button", { name: /new version/i }));

    expect(
      await screen.findByDisplayValue(/Draft body v3 of the brand kit/),
    ).toBeInTheDocument();
  });
});

describe("SkillsLibrary binary files: the version viewer", () => {
  it("renders SKILL.md alongside the binary files", async () => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    await selectBrandKit(user);

    expect(
      await screen.findByText("Published body v2 of the brand kit"),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("list", { name: /binary files/i }),
    ).toBeInTheDocument();
  });

  it("lists each binary file with its path and a human-readable size", async () => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    await selectBrandKit(user);

    expect((await findViewerBinaryRow(LOGO_PATH)).getByText(/2\.0 KB/)).toBeInTheDocument();
    expect((await findViewerBinaryRow(FONT_PATH)).getByText(/1\.5 KB/)).toBeInTheDocument();
    expect((await findViewerBinaryRow(TOOL_PATH)).getByText(/512 B/)).toBeInTheDocument();
    const list = screen.getByRole("list", { name: /binary files/i });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
  });

  it("does not list text files as binary rows", async () => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    await selectBrandKit(user);

    const list = await screen.findByRole("list", { name: /binary files/i });
    expect(within(list).queryByText(/SKILL\.md/)).not.toBeInTheDocument();
  });

  it("gives each binary file a download link to its raw file route, named after the file", async () => {
    const observed = stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    await selectBrandKit(user);

    const link = (await findViewerBinaryRow(LOGO_PATH)).getByRole("link", {
      name: "Download " + LOGO_PATH,
    });
    expect(link.tagName).toBe("A");
    expect(hrefPath(link)).toBe(SKILL_URL + "/versions/2/files/" + LOGO_PATH);
    expect(link).toHaveAttribute("download");
    expect(observed.downloadRequests).toEqual([]);
  });

  it("encodes a nested path segment by segment and keeps the slashes", async () => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    await selectBrandKit(user);

    const link = (await findViewerBinaryRow(FONT_PATH)).getByRole("link", {
      name: "Download " + FONT_PATH,
    });
    expect(link.getAttribute("href")).toMatch(
      new RegExp("/versions/2/files/" + FONT_PATH_ENCODED + "$"),
    );
    expect(hrefPath(link)).toBe(
      SKILL_URL + "/versions/2/files/" + FONT_PATH_ENCODED,
    );
  });

  it("shows no binary files list for a version that has none", async () => {
    stubLibrary();
    server.use(
      http.get(SKILLS_URL, () =>
        HttpResponse.json({
          skills: [{ ...BRAND_KIT, latest_published_version: 1 }],
          count: 1,
        }),
      ),
    );
    const user = userEvent.setup();
    renderLibrary();

    await selectBrandKit(user);
    await screen.findByText("Published body v1 of the brand kit");

    expect(
      screen.queryByRole("list", { name: /binary files/i }),
    ).not.toBeInTheDocument();
  });

  it("shows binary files and their downloads to a plain member", async () => {
    adminState.current.role = "member";
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    await selectBrandKit(user);

    expect(
      (await findViewerBinaryRow(LOGO_PATH)).getByRole("link", {
        name: "Download " + LOGO_PATH,
      }),
    ).toBeInTheDocument();
  });
});

describe("SkillsLibrary binary files: download a version as a zip", () => {
  it("offers one Download .zip link in the viewer for the version it shows", async () => {
    const observed = stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    await selectBrandKit(user);
    await screen.findByText("Published body v2 of the brand kit");

    // The history rows carry their own; the viewer's is the one outside them.
    const viewerLinks = screen
      .getAllByRole("link", { name: /download \.zip/i })
      .filter((link) => !link.closest('[data-testid^="skill-version-row-"]'));
    expect(viewerLinks).toHaveLength(1);
    const link = viewerLinks[0]!;
    expect(link.tagName).toBe("A");
    expect(link).toHaveAccessibleName("Download .zip of version 2");
    expect(hrefPath(link)).toBe(SKILL_URL + "/versions/2/export");
    expect(link).toHaveAttribute("download");
    expect(observed.downloadRequests).toEqual([]);
  });

  it("offers the viewer's Download .zip link to a plain member", async () => {
    adminState.current.role = "member";
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    await selectBrandKit(user);
    await screen.findByText("Published body v2 of the brand kit");

    expect(
      screen
        .getAllByRole("link", { name: /download \.zip/i })
        .filter((link) => !link.closest('[data-testid^="skill-version-row-"]')),
    ).toHaveLength(1);
  });

  it("offers no viewer Download .zip link while no version is shown", async () => {
    stubLibrary();
    server.use(
      http.get(SKILLS_URL, () =>
        HttpResponse.json({
          skills: [{ ...BRAND_KIT, latest_published_version: null }],
          count: 1,
        }),
      ),
    );
    const user = userEvent.setup();
    renderLibrary();

    await selectBrandKit(user);

    expect(
      screen
        .queryAllByRole("link", { name: /download \.zip/i })
        .filter((link) => !link.closest('[data-testid^="skill-version-row-"]')),
    ).toEqual([]);
  });
});

describe("SkillsLibrary binary files: the editor", () => {
  it("lists binary files with path and size", async () => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    const dialog = await openNewVersionDialog(user);

    expect(editorBinaryRow(dialog, LOGO_PATH).getByText(/2\.0 KB/)).toBeInTheDocument();
    expect(editorBinaryRow(dialog, FONT_PATH).getByText(/1\.5 KB/)).toBeInTheDocument();
    expect(editorBinaryRow(dialog, TOOL_PATH).getByText(/512 B/)).toBeInTheDocument();
  });

  it("keeps binary files read-only: no path input and no content textarea for them", async () => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    const dialog = await openNewVersionDialog(user);

    expect(dialog.getByRole("list", { name: /binary files/i })).toBeInTheDocument();
    for (const path of [LOGO_PATH, FONT_PATH, TOOL_PATH]) {
      expect(dialog.queryByDisplayValue(path)).not.toBeInTheDocument();
    }
    // SKILL.md, plus the path and content of the one additional text file.
    expect(dialog.getAllByRole("textbox")).toHaveLength(3);
  });

  it("still pre-fills text files as editable fields", async () => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    const dialog = await openNewVersionDialog(user);

    expect(dialog.getByDisplayValue("references/palette.md")).toBeInTheDocument();
    expect(dialog.getByDisplayValue("Use the teal accent")).toBeInTheDocument();
  });

  it("gives each binary file a remove button named after the file", async () => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    const dialog = await openNewVersionDialog(user);

    for (const path of [LOGO_PATH, FONT_PATH, TOOL_PATH]) {
      expect(
        editorBinaryRow(dialog, path).getByRole("button", {
          name: "Remove " + path,
        }),
      ).toBeInTheDocument();
    }
  });

  it("resends untouched binary files as references, never as content", async () => {
    const observed = stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    const dialog = await openNewVersionDialog(user);
    const sentFile = await submitNewVersion(dialog, user, observed);

    for (const [path, sha256] of [
      [LOGO_PATH, LOGO_SHA],
      [FONT_PATH, FONT_SHA],
      [TOOL_PATH, TOOL_SHA],
    ] as const) {
      const entry = sentFile(path);
      expect(entry, "no entry sent for " + path).toBeDefined();
      expect(entry).toMatchObject({ path, sha256, binary: true });
      // The backend rejects an entry carrying more than one of content,
      // content_base64 and sha256, null included only by luck.
      expect(entry).not.toHaveProperty("content");
      expect(entry).not.toHaveProperty("content_base64");
    }
  });

  it("keeps the executable flag on a binary reference and leaves it off the others", async () => {
    const observed = stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    const dialog = await openNewVersionDialog(user);
    const sentFile = await submitNewVersion(dialog, user, observed);

    expect(sentFile(TOOL_PATH)).toMatchObject({
      sha256: TOOL_SHA,
      binary: true,
      executable: true,
    });
    expect(sentFile(LOGO_PATH)?.executable ?? false).toBe(false);
  });

  it("sends text files as path and content with no digest or size", async () => {
    const observed = stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    const dialog = await openNewVersionDialog(user);
    const sentFile = await submitNewVersion(dialog, user, observed);

    expect(observed.versionPosts[0]!.files).toHaveLength(5);
    for (const [path, content] of [
      ["SKILL.md", "Draft body v3 of the brand kit"],
      ["references/palette.md", "Use the teal accent"],
    ] as const) {
      const entry = sentFile(path);
      expect(entry).toMatchObject({ path, content });
      // A text entry that also carried sha256 would be a 422.
      expect(entry).not.toHaveProperty("sha256");
      expect(entry).not.toHaveProperty("size");
      expect(entry).not.toHaveProperty("content_base64");
      expect(entry?.binary ?? false).toBe(false);
    }
  });

  it("sends an edited text file's new content next to the binary references", async () => {
    const observed = stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    const dialog = await openNewVersionDialog(user);
    const paletteContent = dialog.getByDisplayValue("Use the teal accent");
    await user.clear(paletteContent);
    await user.type(paletteContent, "Use the coral accent");
    const sentFile = await submitNewVersion(dialog, user, observed);

    expect(sentFile("references/palette.md")).toMatchObject({
      content: "Use the coral accent",
    });
    expect(sentFile(LOGO_PATH)).toMatchObject({
      sha256: LOGO_SHA,
      binary: true,
    });
  });

  it("leaves a removed binary file out of the request and keeps the rest", async () => {
    const observed = stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    const dialog = await openNewVersionDialog(user);
    await user.click(
      editorBinaryRow(dialog, LOGO_PATH).getByRole("button", {
        name: "Remove " + LOGO_PATH,
      }),
    );
    expect(dialog.queryByText(LOGO_PATH)).not.toBeInTheDocument();
    const sentFile = await submitNewVersion(dialog, user, observed);

    expect(sentFile(LOGO_PATH)).toBeUndefined();
    expect(sentFile(FONT_PATH)).toMatchObject({ sha256: FONT_SHA, binary: true });
    expect(sentFile(TOOL_PATH)).toMatchObject({ sha256: TOOL_SHA, binary: true });
    expect(observed.versionPosts[0]!.files).toHaveLength(4);
  });

  it("shows no binary files list when the source version has none", async () => {
    stubLibrary();
    server.use(
      http.get(SKILL_URL, () =>
        HttpResponse.json({
          ...BRAND_KIT,
          versions: [versionMeta(1, "published")],
          lint_warnings: [],
        }),
      ),
      versionHistoryHandler(SKILLS_URL, () => [versionMeta(1, "published")]),
    );
    const user = userEvent.setup();
    renderLibrary();

    await user.click(await screen.findByText("Brand Kit"));
    await screen.findByText("Version 1");
    await user.click(screen.getByRole("button", { name: /new version/i }));
    const dialog = within(await screen.findByRole("dialog"));
    await dialog.findByDisplayValue(/Published body v1 of the brand kit/);

    expect(
      dialog.queryByRole("list", { name: /binary files/i }),
    ).not.toBeInTheDocument();
  });
});
