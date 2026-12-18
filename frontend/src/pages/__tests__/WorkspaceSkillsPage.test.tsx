// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { Route, Routes, useLocation } from "react-router-dom";
import {
  renderWithProviders,
  screen,
  userEvent,
  waitFor,
  within,
} from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";

// jsdom has no layout, so the real Marquee never detects overflow and always
// renders its static line. Marking the component instead shows whether the
// subtitle is handed to it at all.
const MARQUEE = "marquee-strip";
vi.mock("@/components/ui/marquee", () => ({
  Marquee: ({ text }: { text: string }) => (
    <p data-testid="marquee-strip">{text}</p>
  ),
}));

const roleState = { current: "admin" as string | null };
vi.mock("@/hooks/useWorkspaceAdmin", () => ({
  useWorkspaceAdmin: () => ({
    role: roleState.current,
    isAdmin: roleState.current === "admin" || roleState.current === "owner",
    isLoading: false,
    isError: false,
  }),
}));

import { WorkspaceSkillsPage } from "@/pages/WorkspaceSkillsPage";
import {
  ANTHROPIC_SOURCE,
  PINNED_SOURCE,
  RELEASE_CHECKLIST,
  SKILLS_URL,
  findRow,
  findRowItem,
  findSection,
  searchBox,
  skillFixture,
  stubLibrary,
} from "@/features/skills/components/__tests__/skills-library-harness";

beforeEach(() => {
  roleState.current = "admin";
});

const SLUG = "acme";
const SUBTITLE =
  "Reusable methods your agents follow. Bind them to boards, or install them in your own agent sessions.";

function stubSkillEndpoints() {
  server.use(
    http.get(`/api/workspaces/${SLUG}/skills`, () =>
      HttpResponse.json({
        skills: [
          {
            id: "skill-1",
            slug: "release-checklist",
            name: "Release Checklist",
            description: "Steps for tagging and shipping a release",
            latest_published_version: 2,
            origin: "workspace",
            updated_at: "2026-08-20T10:00:00Z",
          },
          {
            id: "skill-2",
            slug: "incident-triage",
            name: "Incident Triage",
            description: "How to route production incidents",
            latest_published_version: 1,
            origin: "catalog",
            updated_at: "2026-08-21T10:00:00Z",
          },
        ],
        count: 2,
      }),
    ),
    http.get(`/api/workspaces/${SLUG}/skill-catalog`, () =>
      HttpResponse.json({ entries: [] }),
    ),
  );
}

const LOCATION_SEARCH = "page-location-search";

function LocationSearchProbe() {
  return <span data-testid={LOCATION_SEARCH}>{useLocation().search}</span>;
}

function renderPage(search = "") {
  renderWithProviders(
    <Routes>
      <Route
        path="/:slug/skills"
        element={
          <>
            <WorkspaceSkillsPage />
            <LocationSearchProbe />
          </>
        }
      />
    </Routes>,
    { routerProps: { initialEntries: [`/${SLUG}/skills${search}`] } },
  );
}

describe("Workspace Skills page", () => {
  it("lets a first-time reader skip the expanded guide and clear a successful search", async () => {
    const user = userEvent.setup();
    stubLibrary({ skills: [] });
    renderPage();
    await findSection("catalog");
    await user.click(screen.getByRole("button", { name: "Search library" }));
    expect(searchBox()).toHaveFocus();
    await user.type(searchBox(), "postmortem{ArrowDown}");
    expect(searchBox()).toHaveAttribute("aria-activedescendant");
    await user.click(screen.getByRole("button", { name: "Clear search" }));
    expect(searchBox()).toHaveValue("");
    expect(searchBox()).toHaveFocus();
    expect(searchBox()).not.toHaveAttribute("aria-activedescendant");
  });

  it("offers a retry when the skills list failed instead of claiming the workspace is empty", async () => {
    const user = userEvent.setup();
    stubLibrary();
    let failed = true;
    server.use(http.get(SKILLS_URL, () => failed
      ? new HttpResponse(null, { status: 503 })
      : HttpResponse.json({ skills: [RELEASE_CHECKLIST], count: 1 })));
    renderPage();
    const error = await screen.findByRole("alert");
    expect(screen.queryByText("No skills yet")).not.toBeInTheDocument();
    failed = false;
    await user.click(within(error).getByRole("button", { name: /retry|try again/i }));
    expect(await findRow("workspace", "Release Checklist")).toBeInTheDocument();
  });

  it("mounts at /:slug/skills and lists the workspace's skills", async () => {
    stubSkillEndpoints();
    renderPage();

    expect(await screen.findByText("Release Checklist")).toBeInTheDocument();
    expect(screen.getByText("Incident Triage")).toBeInTheDocument();
  });

  it("renders a skills heading", async () => {
    stubSkillEndpoints();
    renderPage();

    expect(
      await screen.findByRole("heading", { name: /^skills$/i }),
    ).toBeInTheDocument();
  });

  // No descriptive subtitle under a page title (ENCARGO ruling 26.5): what
  // skills are is said once, by the "How skills work" guide right below.
  it("puts no subtitle under the title, and nothing in a marquee", async () => {
    stubSkillEndpoints();
    renderPage();

    await screen.findByText("Release Checklist");

    expect(screen.queryByText(SUBTITLE)).not.toBeInTheDocument();
    expect(screen.queryByTestId(MARQUEE)).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "How skills work" })).toBeInTheDocument();
  });

  it("lays the library out as one list with its sections, not as tabs", async () => {
    stubSkillEndpoints();
    renderPage();

    expect(
      await screen.findByRole("group", { name: /^In this workspace/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toHaveAttribute(
      "placeholder",
      "Search skills, the catalog and sources",
    );
    expect(
      screen.queryByRole("button", { name: /^from catalog$/i }),
    ).not.toBeInTheDocument();
  });

  it("opens the skill a link names with ?skill=", async () => {
    stubSkillEndpoints();
    renderPage("?skill=incident-triage");

    expect(
      await screen.findByRole("heading", { name: "Incident Triage" }),
    ).toBeInTheDocument();
  });
});

// The page owns the import dialog: the header button and every entry point
// the library reports open it, and a finished import selects the new skill.
const IMPORT_BUTTON = "Import";
const IMPORT_DIALOG = "Import a skill";
const SOURCE_BOX = "GitHub repository";

async function findImportDialog() {
  return screen.findByRole("dialog", { name: IMPORT_DIALOG });
}

async function findSourceBox() {
  return within(await findImportDialog()).getByRole("textbox", {
    name: SOURCE_BOX,
  });
}

describe("Workspace Skills page: the Import button in the header", () => {
  it.each([["member"], ["admin"], ["owner"]])(
    "shows it to a %s",
    async (role) => {
      roleState.current = role;
      stubLibrary({ sources: [ANTHROPIC_SOURCE] });
      renderPage();

      expect(
        await screen.findByRole("button", { name: IMPORT_BUTTON }),
      ).toBeInTheDocument();
    },
  );

  it("places it before New skill", async () => {
    stubLibrary({ sources: [ANTHROPIC_SOURCE] });
    renderPage();

    const importButton = await screen.findByRole("button", {
      name: IMPORT_BUTTON,
    });
    const newSkillButton = screen.getByRole("button", { name: "New skill" });

    expect(
      importButton.compareDocumentPosition(newSkillButton) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("hides it from a viewer", async () => {
    roleState.current = "viewer";
    stubLibrary({ sources: [ANTHROPIC_SOURCE] });
    renderPage();
    await findSection("workspace");

    expect(
      screen.queryByRole("button", { name: IMPORT_BUTTON }),
    ).not.toBeInTheDocument();
  });

  it("hides it when the server has importing turned off", async () => {
    stubLibrary({ sources: [ANTHROPIC_SOURCE], importEnabled: false });
    renderPage();
    await findSection("workspace");
    // The sources read settles after the list: give the button time to show.
    await new Promise((settle) => setTimeout(settle, 60));

    expect(
      screen.queryByRole("button", { name: IMPORT_BUTTON }),
    ).not.toBeInTheDocument();
  });

  it("opens the import dialog on an empty Source step", async () => {
    stubLibrary({ sources: [ANTHROPIC_SOURCE] });
    const user = userEvent.setup();
    renderPage();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(await screen.findByRole("button", { name: IMPORT_BUTTON }));

    expect(await findSourceBox()).toHaveValue("");
  });
});

describe("Workspace Skills page: entry points into the import dialog", () => {
  it("opens with the repository typed into the search box", async () => {
    stubLibrary({ sources: [ANTHROPIC_SOURCE] });
    const user = userEvent.setup();
    renderPage();
    await findSection("workspace");

    await user.type(searchBox(), "octo/skills");
    await user.click(await findRow("github", "Look for skills in octo/skills"));

    expect(await findSourceBox()).toHaveValue("octo/skills");
  });

  it("opens with a suggested source and its pinned ref from the row's Browse", async () => {
    stubLibrary({ sources: [ANTHROPIC_SOURCE, PINNED_SOURCE] });
    const user = userEvent.setup();
    renderPage();

    const pinnedRow = await findRowItem("sources", PINNED_SOURCE.name);
    await user.click(within(pinnedRow).getByRole("button", { name: "Browse" }));

    expect(await findSourceBox()).toHaveValue("acme-eng/playbooks@v2");
  });

  it("opens with the source from Browse skills in the source detail", async () => {
    stubLibrary({ sources: [ANTHROPIC_SOURCE] });
    const user = userEvent.setup();
    renderPage("?source=" + ANTHROPIC_SOURCE.id);

    await user.click(
      await screen.findByRole("button", { name: "Browse skills" }),
    );

    expect(await findSourceBox()).toHaveValue(ANTHROPIC_SOURCE.source);
  });

  it("opens empty from the empty state's Import from GitHub", async () => {
    stubLibrary({ skills: [], sources: [ANTHROPIC_SOURCE] });
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole("button", { name: "Import from GitHub" }),
    );

    expect(await findSourceBox()).toHaveValue("");
  });

  it("opens with the newly asked source after an earlier one was closed", async () => {
    stubLibrary({ sources: [ANTHROPIC_SOURCE, PINNED_SOURCE] });
    const user = userEvent.setup();
    renderPage();
    const pinnedRow = await findRowItem("sources", PINNED_SOURCE.name);
    await user.click(within(pinnedRow).getByRole("button", { name: "Browse" }));
    await findSourceBox();
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    await user.click(screen.getByRole("button", { name: IMPORT_BUTTON }));

    expect(await findSourceBox()).toHaveValue("");
  });
});

describe("Workspace Skills page: after an import", () => {
  const COMMIT = "e4bb5d960d87126ff3b3a8af1a104b7db67560ba";
  const PDF_FORMS = skillFixture({
    slug: "pdf-forms",
    name: "PDF Forms",
    latest_published_version: null,
    origin: "github:anthropics/skills/skills/pdf-forms",
  });

  function stubImportOfPdfForms() {
    stubLibrary({ sources: [ANTHROPIC_SOURCE] });
    let landed = false;
    server.use(
      http.get(SKILLS_URL, () => {
        const skills = landed
          ? [RELEASE_CHECKLIST, PDF_FORMS]
          : [RELEASE_CHECKLIST];
        return HttpResponse.json({ skills, count: skills.length });
      }),
      http.get(SKILLS_URL + "/pdf-forms", () =>
        HttpResponse.json({
          ...PDF_FORMS,
          versions: [{ version: 1, status: "draft" }],
        }),
      ),
      http.post(SKILLS_URL + "/import", async ({ request }) => {
        const body = (await request.json()) as { path?: string | null };
        if (!body.path) {
          return HttpResponse.json({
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
          });
        }
        landed = true;
        return HttpResponse.json(
          {
            status: "created",
            skill: { slug: "pdf-forms", name: "PDF Forms" },
            version: 1,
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
            diff_from_version: null,
          },
          { status: 201 },
        );
      }),
    );
  }

  it("selects the imported skill once it is kept as a draft", async () => {
    stubImportOfPdfForms();
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: IMPORT_BUTTON }));
    const dialog = within(await findImportDialog());
    await user.type(
      dialog.getByRole("textbox", { name: SOURCE_BOX }),
      "anthropics/skills",
    );
    await user.click(dialog.getByRole("button", { name: "Find skills" }));
    await user.click(await dialog.findByRole("button", { name: /pdf-forms/ }));
    await user.click(dialog.getByRole("button", { name: "Import as draft" }));

    await user.click(
      await dialog.findByRole("button", { name: "Keep as draft" }),
    );

    await waitFor(() =>
      expect(screen.getByTestId(LOCATION_SEARCH)).toHaveTextContent(
        "?skill=pdf-forms",
      ),
    );
    expect(
      await screen.findByRole("heading", { name: "PDF Forms" }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });
});
