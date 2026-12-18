// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import {
  Route,
  Routes,
  useLocation,
  useNavigationType,
} from "react-router-dom";
import { renderWithProviders, screen, within } from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";
import { SkillsLibrary } from "@/features/skills/components/SkillsLibrary";
import { versionHistoryHandler } from "./skill-version-history";

// Shared fixtures for the single-list library suites (unifiedList, keyboard,
// urlSelection, statusChips, detailContent). The role mock stays in each test
// file: vi.mock is hoisted per file.

export const SLUG = "acme";
const WORKSPACE_URL = "/api/workspaces/" + SLUG;
export const SKILLS_URL = WORKSPACE_URL + "/skills";
export const CATALOG_URL = WORKSPACE_URL + "/skill-catalog";
export const SOURCES_URL = WORKSPACE_URL + "/skill-sources";

export interface SkillFixture {
  id: string;
  slug: string;
  name: string;
  description: string;
  latest_published_version: number | null;
  origin: string | null;
  updated_at: string;
  archived_at: string | null;
  toolsets: string[];
  // Being added by the backend; absent on today's API.
  latest_version_status?: string;
  has_pending_proposal?: boolean;
}

export function skillFixture(
  overrides: Partial<SkillFixture> & Pick<SkillFixture, "slug" | "name">,
): SkillFixture {
  return {
    id: "skill-" + overrides.slug,
    description: "",
    latest_published_version: 1,
    origin: null,
    updated_at: "2026-08-20T10:00:00Z",
    archived_at: null,
    toolsets: [],
    ...overrides,
  };
}

export const RELEASE_CHECKLIST = skillFixture({
  slug: "release-checklist",
  name: "Release Checklist",
  description: "Steps for tagging and shipping a release",
  latest_published_version: 2,
});

export const INCIDENT_TRIAGE = skillFixture({
  slug: "incident-triage",
  name: "Incident Triage",
  description: "How to route production incidents",
});

export interface CatalogEntryFixture {
  catalog_id: string;
  catalog_version: number;
  name: string;
  description: string;
  toolsets?: string[];
}

export const POSTMORTEM_ENTRY: CatalogEntryFixture = {
  catalog_id: "postmortem-writer",
  catalog_version: 3,
  name: "Postmortem Writer",
  description: "Guidance for writing blameless postmortems",
};

// Shape of GET /skill-sources entries (design spec, section 8).
export interface SourceFixture {
  id: string;
  source: string;
  ref: string | null;
  name: string;
  publisher: string;
  description: string;
  url: string;
  license_spdx: string | null;
  tags: string[];
  skills_count: number | null;
  highlights: { path: string; name: string; description: string }[];
  note: string | null;
}

export const ANTHROPIC_SOURCE: SourceFixture = {
  id: "anthropics-skills",
  source: "anthropics/skills",
  ref: null,
  name: "Anthropic skills",
  publisher: "Anthropic",
  description: "Document and office skills maintained by Anthropic",
  url: "https://github.com/anthropics/skills",
  license_spdx: "Apache-2.0",
  tags: ["documents", "office"],
  skills_count: 17,
  highlights: [
    {
      path: "skills/pdf-forms",
      name: "pdf-forms",
      description: "Fill and extract PDF forms",
    },
  ],
  note: null,
};

export const PINNED_SOURCE: SourceFixture = {
  id: "acme-playbooks",
  source: "acme-eng/playbooks",
  ref: "v2",
  name: "Acme playbooks",
  publisher: "Acme Engineering",
  description: "Operational runbooks for on-call teams",
  url: "https://github.com/acme-eng/playbooks",
  license_spdx: null,
  tags: ["operations"],
  skills_count: null,
  highlights: [],
  note: null,
};

interface VersionFixture {
  version: number;
  status: string;
}

interface LibraryStubOptions {
  skills?: SkillFixture[];
  entries?: CatalogEntryFixture[];
  /** "missing" answers 404, as today's backend does; "failing" answers 500. */
  sources?: SourceFixture[] | "missing" | "failing";
  importEnabled?: boolean;
  catalogFails?: boolean;
  versionsBySlug?: Record<string, VersionFixture[]>;
  skillMarkdownBySlug?: Record<string, string>;
  policy?: "reviewed" | "trusted_team";
}

function defaultVersions(skill: SkillFixture): VersionFixture[] {
  return skill.latest_published_version === null
    ? [{ version: 1, status: "draft" }]
    : [{ version: skill.latest_published_version, status: "published" }];
}

/**
 * Stubs the REST surface the library reads. Returns live observation state so
 * a test can assert on traffic and flip a failing catalog back to healthy.
 */
export function stubLibrary({
  skills = [RELEASE_CHECKLIST, INCIDENT_TRIAGE],
  entries = [POSTMORTEM_ENTRY],
  sources = "missing",
  importEnabled = true,
  catalogFails = false,
  versionsBySlug = {},
  skillMarkdownBySlug = {},
  policy = "reviewed",
}: LibraryStubOptions = {}) {
  const observed = {
    versionRequests: [] as string[],
    activatePosts: [] as string[],
    catalogFetches: 0,
    catalogFails,
  };
  let liveSkills = [...skills];

  function versionsOf(skillSlug: string) {
    const skill = liveSkills.find((s) => s.slug === skillSlug);
    if (!skill) return undefined;
    return versionsBySlug[skillSlug] ?? defaultVersions(skill);
  }

  server.use(
    http.get(WORKSPACE_URL + "/config", () =>
      HttpResponse.json({ skills_policy: policy }),
    ),
    http.get(WORKSPACE_URL + "/approvals", () => HttpResponse.json([])),
    http.get(SKILLS_URL, () =>
      HttpResponse.json({ skills: liveSkills, count: liveSkills.length }),
    ),
    http.get(SKILLS_URL + "/:skillSlug", ({ params }) => {
      const skill = liveSkills.find((s) => s.slug === params.skillSlug);
      if (!skill) return new HttpResponse(null, { status: 404 });
      return HttpResponse.json({ ...skill, versions: versionsOf(skill.slug) });
    }),
    versionHistoryHandler(SKILLS_URL, versionsOf),
    http.get(SKILLS_URL + "/:skillSlug/versions/:n", ({ params }) => {
      const skillSlug = params.skillSlug as string;
      const version = Number(params.n);
      observed.versionRequests.push(skillSlug + "@" + version);
      const status =
        versionsOf(skillSlug)?.find((v) => v.version === version)?.status ??
        "published";
      return HttpResponse.json({
        files: [
          {
            path: "SKILL.md",
            content: skillMarkdownBySlug[skillSlug] ?? "Body of " + skillSlug,
          },
        ],
        version,
        status,
        content_hash: "hash-" + skillSlug + "-" + version,
        toolsets: [],
      });
    }),
    http.get(CATALOG_URL, () => {
      observed.catalogFetches += 1;
      if (observed.catalogFails) {
        return HttpResponse.json({ detail: "boom" }, { status: 500 });
      }
      return HttpResponse.json({ entries });
    }),
    http.post(CATALOG_URL + "/:catalogId/activate", ({ params }) => {
      const catalogId = params.catalogId as string;
      observed.activatePosts.push(catalogId);
      const entry = entries.find((e) => e.catalog_id === catalogId);
      const activated = skillFixture({
        slug: catalogId,
        name: entry?.name ?? catalogId,
        description: entry?.description ?? "",
        origin: "catalog:" + catalogId + "@" + (entry?.catalog_version ?? 1),
      });
      liveSkills = [...liveSkills, activated];
      return HttpResponse.json(
        { ...activated, versions: [{ version: 1, status: "published" }] },
        { status: 201 },
      );
    }),
    http.get(SOURCES_URL, () => {
      if (sources === "missing") return new HttpResponse(null, { status: 404 });
      if (sources === "failing") {
        return HttpResponse.json({ detail: "boom" }, { status: 500 });
      }
      return HttpResponse.json({ import_enabled: importEnabled, sources });
    }),
  );
  return observed;
}

export const LOCATION_PROBE = "location-probe";

// Exposes the router's current query string and how it was reached, so URL
// selection is asserted on the real location rather than on component state.
function LocationProbe() {
  const location = useLocation();
  const navigationType = useNavigationType();
  return (
    <span data-testid={LOCATION_PROBE} data-navigation-type={navigationType}>
      {location.search}
    </span>
  );
}

interface RenderLibraryOptions {
  /** Query string the page is opened with, e.g. "?skill=incident-triage". */
  search?: string;
  onImportFrom?: (request: { source: string; ref: string | null }) => void;
  beside?: ReactNode;
}

export function renderLibrary({
  search = "",
  onImportFrom,
  beside,
}: RenderLibraryOptions = {}) {
  return renderWithProviders(
    <Routes>
      <Route
        path="/:slug/skills"
        element={
          <>
            <SkillsLibrary onImportFrom={onImportFrom} />
            <LocationProbe />
            {beside}
          </>
        }
      />
    </Routes>,
    { routerProps: { initialEntries: ["/" + SLUG + "/skills" + search] } },
  );
}

export function locationSearch() {
  return screen.getByTestId(LOCATION_PROBE).textContent;
}

export function searchBox() {
  return screen.getByRole("searchbox");
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export const SECTION = {
  workspace: "In this workspace",
  catalog: "Built-in catalog",
  sources: "Suggested sources",
  github: "Import from GitHub",
} as const;

type SectionName = keyof typeof SECTION;

// A section is a role="group" named by its heading. The heading carries the
// count, so the name is the title plus that number and nothing else.
function sectionNamePattern(section: SectionName, count?: number) {
  const title = escapeRegExp(SECTION[section]);
  return count === undefined
    ? new RegExp("^" + title)
    : new RegExp("^" + title + "\\D*" + count + "\\D*$");
}

export function findSection(section: SectionName, count?: number) {
  return screen.findByRole("group", {
    name: sectionNamePattern(section, count),
  });
}

export function querySection(section: SectionName) {
  return screen.queryByRole("group", { name: sectionNamePattern(section) });
}

/** A row's main target: the button that opens it (its other actions sit beside it). */
export function rowButtons(sectionGroup: HTMLElement) {
  return within(sectionGroup)
    .getAllByRole("listitem")
    .map((item) => within(item).getAllByRole("button")[0]!);
}

/** Names of the rows a section shows, in order. Each row leads with its name. */
export function rowNames(sectionGroup: HTMLElement, knownNames: string[]) {
  return rowButtons(sectionGroup)
    .map((option) => {
      const text = option.textContent ?? "";
      return (
        [...knownNames]
          .sort((a, b) => b.length - a.length)
          .find((name) => text.includes(name)) ?? text
      );
    });
}

export async function findRow(section: SectionName, name: string) {
  const group = await findSection(section);
  return within(group).findByRole("button", {
    name: new RegExp(escapeRegExp(name)),
  });
}

/**
 * The list item around a row: the row's button plus its chips and inline action.
 */
export async function findRowItem(section: SectionName, name: string) {
  const option = await findRow(section, name);
  const item = option.closest("li");
  if (!item) throw new Error('row "' + name + '" is not inside a list item');
  return item as HTMLElement;
}

export function activeOption() {
  const activeId = searchBox().getAttribute("aria-activedescendant");
  return activeId ? document.getElementById(activeId) : null;
}
