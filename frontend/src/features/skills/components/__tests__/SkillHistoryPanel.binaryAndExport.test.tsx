// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import {
  renderWithProviders,
  screen,
  waitFor,
  within,
  userEvent,
} from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";
import { SkillHistoryPanel } from "@/features/skills/components/SkillHistoryPanel";

const SLUG = "acme";
const SKILL_SLUG = "brand-kit";
const SKILL_URL = "/api/workspaces/" + SLUG + "/skills/" + SKILL_SLUG;

const OLD_SHA = "a".repeat(64);
const NEW_SHA = "b".repeat(64);

function versionRow(version: number, status: string) {
  return {
    version,
    status,
    content_hash: "hash-" + version,
    created_at: "2026-11-0" + version + "T10:00:00Z",
    base_version: version > 1 ? version - 1 : null,
    reason: null,
    provenance: null,
    lint_warnings: null,
  };
}

// One of every status: the zip is offered whatever state the version is in.
const VERSIONS = [
  versionRow(5, "proposed"),
  versionRow(4, "draft"),
  versionRow(3, "published"),
  versionRow(2, "rejected"),
  versionRow(1, "published"),
];

type TextDiff = {
  path: string;
  change: "added" | "modified" | "deleted";
  before: string | null;
  after: string | null;
  before_executable: boolean | null;
  after_executable: boolean | null;
};

type BinaryDiff = Omit<TextDiff, "before" | "after"> & {
  binary: true;
  before: null;
  after: null;
  before_sha256: string | null;
  after_sha256: string | null;
  before_size: number | null;
  after_size: number | null;
};

function binaryDiff(
  path: string,
  change: BinaryDiff["change"],
  beforeSize: number | null,
  afterSize: number | null,
): BinaryDiff {
  return {
    path,
    change,
    binary: true,
    before: null,
    after: null,
    before_executable: beforeSize === null ? null : false,
    after_executable: afterSize === null ? null : false,
    before_sha256: beforeSize === null ? null : OLD_SHA,
    after_sha256: afterSize === null ? null : NEW_SHA,
    before_size: beforeSize,
    after_size: afterSize,
  };
}

function stubPanel(diffFiles: (TextDiff | BinaryDiff)[] = []) {
  const observed = { exportRequests: [] as string[] };
  server.use(
    http.get(SKILL_URL + "/versions", () =>
      HttpResponse.json({ items: VERSIONS, next_before_version: null }),
    ),
    http.get(SKILL_URL + "/diff", ({ request }) => {
      const params = new URL(request.url).searchParams;
      return HttpResponse.json({
        from_version: Number(params.get("from_version")),
        to_version: Number(params.get("to_version")),
        files: diffFiles,
      });
    }),
    http.get(SKILL_URL + "/versions/:n/export", ({ request }) => {
      observed.exportRequests.push(new URL(request.url).pathname);
      return new HttpResponse(null, { status: 200 });
    }),
  );
  return observed;
}

function renderPanel(canWriteSkills = false) {
  return renderWithProviders(
    <SkillHistoryPanel
      slug={SLUG}
      skillSlug={SKILL_SLUG}
      latestPublishedVersion={3}
      canWriteSkills={canWriteSkills}
    />,
  );
}

async function findRow(version: number) {
  return within(await screen.findByTestId("skill-version-row-" + version));
}

async function openDiffFile(path: string) {
  const user = userEvent.setup();
  renderPanel();
  await user.click(
    (await findRow(3)).getByRole("button", { name: /view changes/i }),
  );
  const diff = within(await screen.findByTestId("skill-version-diff"));
  return waitFor(() => {
    const match = diff
      .queryAllByTestId("skill-diff-file")
      .find((candidate) => within(candidate).queryByText(path));
    expect(match, "no diff entry for " + path).toBeDefined();
    return match!;
  });
}

function hrefPath(link: HTMLElement) {
  return new URL(link.getAttribute("href") ?? "", "http://localhost").pathname;
}

describe("SkillHistoryPanel: binary files in a diff", () => {
  it("says a changed binary file changed, with the size before and after", async () => {
    stubPanel([binaryDiff("assets/logo.png", "modified", 1536, 2048)]);

    const file = await openDiffFile("assets/logo.png");

    expect(
      within(file).getByText("Binary file changed (1.5 KB to 2.0 KB)"),
    ).toBeInTheDocument();
    expect(within(file).getByText("Modified")).toBeInTheDocument();
  });

  it("renders no line diff and no preformatted block for a changed binary file", async () => {
    stubPanel([binaryDiff("assets/logo.png", "modified", 1536, 2048)]);

    const file = await openDiffFile("assets/logo.png");
    await within(file).findByText(/binary file changed/i);

    expect(within(file).queryByTestId("line-diff")).not.toBeInTheDocument();
    expect(
      within(file).queryByTestId("line-diff-identical"),
    ).not.toBeInTheDocument();
    expect(file.querySelector("pre")).toBeNull();
  });

  it("says an added binary file was added, with its size and no content block", async () => {
    stubPanel([binaryDiff("assets/logo.png", "added", null, 2048)]);

    const file = await openDiffFile("assets/logo.png");

    expect(
      within(file).getByText("Binary file added (2.0 KB)"),
    ).toBeInTheDocument();
    expect(within(file).getByText("Added")).toBeInTheDocument();
    expect(file.querySelector("pre")).toBeNull();
  });

  it("says a removed binary file was removed, with the size it had and no content block", async () => {
    stubPanel([binaryDiff("assets/logo.png", "deleted", 512, null)]);

    const file = await openDiffFile("assets/logo.png");

    expect(
      within(file).getByText("Binary file removed (512 B)"),
    ).toBeInTheDocument();
    expect(within(file).getByText("Removed")).toBeInTheDocument();
    expect(file.querySelector("pre")).toBeNull();
  });

  // A text file replaced by a binary one at the same path arrives as a
  // modified binary entry with sizes for both sides.
  it("treats text that became binary as a binary change, not a line diff", async () => {
    stubPanel([binaryDiff("assets/icon.svg", "modified", 300, 4096)]);

    const file = await openDiffFile("assets/icon.svg");

    expect(
      within(file).getByText("Binary file changed (300 B to 4.0 KB)"),
    ).toBeInTheDocument();
    expect(within(file).queryByTestId("line-diff")).not.toBeInTheDocument();
  });

  it("still reports the executable bit changing on a binary file", async () => {
    stubPanel([
      {
        ...binaryDiff("bin/tool", "modified", 512, 512),
        before_executable: false,
        after_executable: true,
      },
    ]);

    const file = await openDiffFile("bin/tool");

    expect(within(file).getByText(/marked as executable/i)).toBeInTheDocument();
    expect(within(file).getByText(/binary file changed/i)).toBeInTheDocument();
  });

  it("keeps the line diff for a text file listed next to a binary one", async () => {
    stubPanel([
      binaryDiff("assets/logo.png", "modified", 1536, 2048),
      {
        path: "SKILL.md",
        change: "modified",
        before: "old line\n",
        after: "new line\n",
        before_executable: false,
        after_executable: false,
      },
    ]);

    const file = await openDiffFile("SKILL.md");

    expect(within(file).getByTestId("line-diff")).toBeInTheDocument();
    expect(within(file).queryByText(/binary file/i)).not.toBeInTheDocument();
  });

  it("keeps showing an added text file's content", async () => {
    stubPanel([
      {
        path: "references/notes.md",
        change: "added",
        before: null,
        after: "Brand new notes",
        before_executable: null,
        after_executable: false,
      },
    ]);

    const file = await openDiffFile("references/notes.md");

    expect(within(file).getByText("Brand new notes")).toBeInTheDocument();
    expect(within(file).queryByText(/binary file/i)).not.toBeInTheDocument();
  });
});

describe("SkillHistoryPanel: download a version as a zip", () => {
  it.each(VERSIONS.map((version) => version.version))(
    "gives the row of version %i a Download .zip link to its export route",
    async (version) => {
      const observed = stubPanel();
      renderPanel();

      const link = (await findRow(version)).getByRole("link", {
        name: "Download .zip of version " + version,
      });

      expect(link.tagName).toBe("A");
      expect(link).toHaveTextContent("Download .zip");
      expect(hrefPath(link)).toBe(SKILL_URL + "/versions/" + version + "/export");
      expect(link).toHaveAttribute("download");
      expect(observed.exportRequests).toEqual([]);
    },
  );

  it("offers exactly one Download .zip link per row", async () => {
    stubPanel();
    renderPanel();

    await findRow(1);

    expect(screen.getAllByRole("link", { name: /download \.zip/i })).toHaveLength(
      VERSIONS.length,
    );
  });

  it("keeps the link next to the write actions for someone who can manage skills", async () => {
    stubPanel();
    renderPanel(true);

    const draftRow = await findRow(4);

    expect(
      draftRow.getByRole("link", { name: "Download .zip of version 4" }),
    ).toBeInTheDocument();
    expect(draftRow.getByRole("button", { name: /^publish$/i })).toBeInTheDocument();
  });
});
