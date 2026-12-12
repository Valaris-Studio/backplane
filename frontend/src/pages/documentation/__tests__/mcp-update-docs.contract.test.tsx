// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// How a person learns that their backplane-mcp is behind and applies the
// update, and which MCP definition a client launches when two share a server
// name. The connection guide explains both; the MCP reference documents the
// result fields an agent reads.

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";
import ptBR from "@/i18n/locales/pt-BR.json";
import { SUPPORTED_LANGUAGES, type SupportedLanguage } from "@/i18n/supported-languages";
import { TOOL_DOCS } from "../mcp-reference/data";
import { DocumentationSectionTranslationProvider } from "../section-localization";
import {
  getMissingDocumentationStrings,
  getUnexpectedDocumentationStrings,
  resolveDocumentationSection,
} from "../section-registry";

vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => true }));
vi.mock("@/hooks/use-reduced-motion", () => ({ useReducedMotion: () => true }));

const SLUG = "installing-the-mcp-server";
const UI_COPY = { en, es, "pt-BR": ptBR } as const;

function renderBlock(locale: SupportedLanguage, anchor: string) {
  const resolved = resolveDocumentationSection(locale, SLUG);
  if (!resolved) throw new Error(`Missing documentation section: ${locale}:${SLUG}`);
  const Component = resolved.Component;
  const { container } = render(
    <MemoryRouter initialEntries={[`/documentation/${SLUG}`]}>
      <DocumentationSectionTranslationProvider translations={resolved.translations}>
        <Component />
      </DocumentationSectionTranslationProvider>
    </MemoryRouter>,
  );
  const heading = container.querySelector(`h2#${anchor}`);
  expect(heading, `Stable documentation anchor #${anchor}`).not.toBeNull();
  const nodes: Element[] = [];
  for (let node = heading?.nextElementSibling; node && node.tagName !== "H2"; node = node.nextElementSibling) {
    nodes.push(node);
  }
  return {
    status: resolved.status,
    text: [heading!, ...nodes].map((node) => node.textContent ?? "").join(" ").replace(/\s+/g, " "),
    code: nodes.flatMap((node) => [...node.querySelectorAll("pre code")].map((code) => code.textContent ?? "")),
  };
}

afterEach(cleanup);

describe.each(SUPPORTED_LANGUAGES)("%s: keeping backplane-mcp up to date", (locale) => {
  it("shows how to pin a version", () => {
    const { code } = renderBlock(locale, "updates");
    expect(code.join("\n")).toContain('"args": ["backplane-mcp==<version>"]');
  });

  it("names the API keys controls with the words the app uses", () => {
    const { text } = renderBlock(locale, "updates");
    const ui = UI_COPY[locale];
    expect(text).toContain(ui.settings.apiKeyMcp.updateAvailable);
    expect(text).toContain(ui.settings.apiKeyMcp.copyMessage);
  });

  it("names the signals an agent sees exactly", () => {
    const { text } = renderBlock(locale, "updates");
    for (const token of ["[Backplane MCP update]", "mcp_update", "get_server_info", "whoami"]) {
      expect(text, token).toContain(token);
    }
  });

  it("is translated and has no em or en dashes", () => {
    const { status, text } = renderBlock(locale, "updates");
    expect(status).toBe(locale === "en" ? "source" : "translated");
    expect(text).not.toMatch(/[—–]/);
  });
});

describe.each(SUPPORTED_LANGUAGES)("%s: two definitions with one server name", (locale) => {
  it("gives the commands that show the definition in use", () => {
    const { code } = renderBlock(locale, "definition-precedence");
    expect(code.join("\n")).toContain("claude mcp get valaris");
    expect(code.join("\n")).toContain("codex mcp get valaris");
  });

  it("names the startup field to compare and has no em or en dashes", () => {
    const { text } = renderBlock(locale, "definition-precedence");
    expect(text).toContain("toolsets.startup");
    expect(text).toContain(".mcp.json");
    expect(text).not.toMatch(/[—–]/);
  });
});

it("says the client runs one definition per name and which one Claude Code picks", () => {
  const { text } = renderBlock("en", "definition-precedence");
  expect(text).toMatch(/only one of them runs/i);
  expect(text).toMatch(/local-scope entry added with claude mcp add wins over the project's \.mcp\.json/);
  expect(text).toMatch(/keeps the environment it started with until it is restarted/);
  expect(text).toMatch(/launched from another definition or before the edit/);
});

it("says updates are announced, never applied on their own, and how to apply one", () => {
  const { text } = renderBlock("en", "updates");
  expect(text).toMatch(/Nothing updates on its own/);
  expect(text).toMatch(/older than 0\.10\.5/);
  expect(text).toMatch(/restart or reconnect the MCP server and start a new session/i);
  expect(text).toMatch(/Runner keys and keys created by Companion/);
  expect(text).toMatch(/only when the key's server reported in the last 30 days/);
});

it("says the update line rides on one tool result per session, not on the first", () => {
  const { text } = renderBlock("en", "updates");
  expect(text).toMatch(
    /Once per session, one tool result carries an extra line that starts with \[Backplane MCP update\]/,
  );
  expect(text).not.toMatch(/first tool result/);
});

it.each(["es", "pt-BR"] as const)("keeps the connection guide complete in %s", (locale) => {
  expect(getMissingDocumentationStrings(locale, SLUG)).toEqual([]);
  expect(getUnexpectedDocumentationStrings(locale, SLUG)).toEqual([]);
});

describe("MCP reference", () => {
  function gotchas(name: string): string {
    const doc = TOOL_DOCS.find((tool) => tool.name === name);
    expect(doc, name).toBeDefined();
    return (doc!.gotchas ?? []).join("\n");
  }

  it("documents the update, process start and startup toolsets of get_server_info", () => {
    const text = gotchas("get_server_info");
    expect(text).toMatch(/\bupdate\b[^.]*available[^.]*current[^.]*unknown/);
    expect(text).toContain("process_started_at");
    expect(text).toContain("toolsets.startup");
    expect(text).toContain("VALARIS_MCP_TOOLSETS");
    expect(text).toContain("allowlist_set");
    expect(text).toContain("[Backplane MCP update]");
    expect(text).toMatch(/Once per session, one later successful tool result carries an extra line/);
    expect(text).toMatch(/whoami and get_server_info carry the notice in their own result instead/);
    expect(text).toMatch(/a server started by a runner never adds the line/);
    expect(text).not.toMatch(/first tool result/);
  });

  it("documents the update notice whoami returns", () => {
    expect(gotchas("whoami")).toContain("mcp_update");
  });

  it("says restart_env belongs in the definition that launches the server", () => {
    expect(gotchas("enable_toolsets")).toMatch(/restart_env[^.]*definition that (actually )?launches/);
  });

  it("adds no em or en dashes to the new reference text", () => {
    const added = [...gotchas("get_server_info").split("\n"), ...gotchas("whoami").split("\n"), ...gotchas("enable_toolsets").split("\n")]
      .filter((line) => /process_started_at|mcp_update|definition that|\[Backplane MCP update\]|toolsets\.startup/.test(line));
    expect(added.length).toBeGreaterThan(0);
    for (const line of added) expect(line).not.toMatch(/[—–]/);
  });

  it.each(["es", "pt-BR"] as const)("keeps the MCP tool catalog complete in %s", (locale) => {
    expect(getMissingDocumentationStrings(locale, "mcp-tool-catalog")).toEqual([]);
  });
});

describe.each(SUPPORTED_LANGUAGES)("%s: the MCP_RECOMMENDED_VERSION setting", (locale) => {
  function settingRow() {
    const resolved = resolveDocumentationSection(locale, "environment-variables");
    if (!resolved) throw new Error(`Missing documentation section: ${locale}:environment-variables`);
    const Component = resolved.Component;
    const { container } = render(
      <MemoryRouter initialEntries={["/documentation/environment-variables"]}>
        <DocumentationSectionTranslationProvider translations={resolved.translations}>
          <Component />
        </DocumentationSectionTranslationProvider>
      </MemoryRouter>,
    );
    const row = [...container.querySelectorAll("tr")].find(
      (candidate) => candidate.querySelector("code")?.textContent === "MCP_RECOMMENDED_VERSION",
    );
    expect(row, "MCP_RECOMMENDED_VERSION row").toBeDefined();
    return { status: resolved.status, row: row! };
  }

  it("documents a pinned release and off, translated and without dashes", () => {
    const { status, row } = settingRow();
    const codes = [...row.querySelectorAll("code")].map((code) => code.textContent);
    expect(codes).toEqual(["MCP_RECOMMENDED_VERSION", "0.10.5", "off"]);
    expect(status).toBe(locale === "en" ? "source" : "translated");
    expect(row.textContent).not.toMatch(/[—–]/);
  });
});

it("says what each MCP_RECOMMENDED_VERSION value does", () => {
  const resolved = resolveDocumentationSection("en", "environment-variables")!;
  const Component = resolved.Component;
  const { container } = render(
    <MemoryRouter>
      <Component />
    </MemoryRouter>,
  );
  const row = [...container.querySelectorAll("tr")].find(
    (candidate) => candidate.querySelector("code")?.textContent === "MCP_RECOMMENDED_VERSION",
  );
  const description = (row?.textContent ?? "").replace(/\s+/g, " ");
  expect(description).toMatch(/Empty recommends the version this platform release was qualified with/);
  expect(description).toMatch(/0\.10\.5 recommends that version instead/);
  expect(description).toMatch(/off recommends none: no update notices, and the connection wizard writes the package without a version/);
  expect(description).toMatch(/A value that is not a release also turns recommendations off, and the backend logs a warning/);
});
