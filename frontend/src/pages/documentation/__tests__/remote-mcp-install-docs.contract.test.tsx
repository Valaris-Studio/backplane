// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// Ground truth is the deployment itself: docker-compose.remote-mcp.yml,
// docker-compose.prod.yml, frontend/nginx.conf, backend/app/main.py,
// backend/app/core/remote_mcp.py and mcp-server. Each claim the section makes
// about a command, path or variable is checked against the file that ships it.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { SUPPORTED_LANGUAGES, type SupportedLanguage } from "@/i18n/supported-languages";
import { DOC_SECTIONS } from "../routes";
import { DocumentationSectionTranslationProvider } from "../section-localization";
import { resolveDocumentationSection } from "../section-registry";

vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => true }));
vi.mock("@/hooks/use-reduced-motion", () => ({ useReducedMotion: () => true }));

const SLUG = "enable-the-remote-mcp";
const SECTION_HREF = `../documentation/${SLUG}`;
const EM_DASH = "\u2014";
const EN_DASH = "\u2013";

const BASE = "docker compose -f docker-compose.prod.yml";
const WITH_OVERLAY = `${BASE} -f docker-compose.remote-mcp.yml`;
const SWITCH_ON = `${WITH_OVERLAY} up -d`;
const SWITCH_OFF = `${BASE} up -d --remove-orphans`;

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(testDir, "../../../../..");
const repoFile = (path: string) => readFileSync(join(repoRoot, path), "utf8");

function renderSection(slug: string, locale: SupportedLanguage = "en") {
  const resolved = resolveDocumentationSection(locale, slug);
  if (!resolved) throw new Error(`Missing documentation section: ${locale}:${slug}`);
  const Component = resolved.Component;
  const { container } = render(
    <MemoryRouter initialEntries={[`/documentation/${slug}`]}>
      <DocumentationSectionTranslationProvider translations={resolved.translations}>
        <Component />
      </DocumentationSectionTranslationProvider>
    </MemoryRouter>,
  );
  const code = [...container.querySelectorAll("pre code")].map(
    (node) => node.textContent ?? "",
  );
  return {
    container,
    status: resolved.status,
    text: (container.textContent ?? "").replace(/\s+/g, " "),
    code,
    commandLines: code.flatMap((block) =>
      block.split("\n").map((line) => line.trim()),
    ),
  };
}

function sectionNodes(container: HTMLElement, anchor: string) {
  const heading = container.querySelector(`h2#${anchor}`);
  expect(heading, `Stable documentation anchor #${anchor}`).not.toBeNull();
  const nodes: Element[] = [];
  for (let node = heading?.nextElementSibling; node && node.tagName !== "H2"; node = node.nextElementSibling) {
    nodes.push(node);
  }
  return nodes;
}

function sectionBlock(container: HTMLElement, anchor: string) {
  return sectionNodes(container, anchor)
    .map((node) => node.textContent ?? "")
    .join(" ")
    .replace(/\s+/g, " ");
}

afterEach(cleanup);

describe("remote MCP operator documentation", () => {
  it("lives in the Installing group", () => {
    expect(DOC_SECTIONS.find(({ slug }) => slug === SLUG)?.group).toBe("installing");
  });

  it("switches on with the one command the overlay itself documents", () => {
    expect(repoFile("docker-compose.remote-mcp.yml")).toContain(SWITCH_ON);
    expect(renderSection(SLUG).commandLines).toContain(SWITCH_ON);
  });

  it("switches off with the base file alone and removes the orphaned service", () => {
    const overlay = repoFile("docker-compose.remote-mcp.yml");
    expect(overlay).toContain("--remove-orphans");
    expect(overlay).toMatch(/^ {2}mcp-remote:$/m);

    const { commandLines, text } = renderSection(SLUG);
    expect(commandLines).toContain(SWITCH_OFF);
    expect(text).toContain("mcp-remote");
    expect(text).toMatch(/revoke/i);
  });

  it("keeps the overlay in every Compose command except the one that switches it off", () => {
    const composeCommands = renderSection(SLUG).commandLines.filter((line) =>
      line.startsWith("docker compose"),
    );
    expect(composeCommands.length).toBeGreaterThan(2);
    for (const command of composeCommands) {
      expect(
        command.startsWith(`${WITH_OVERLAY} `) || command === SWITCH_OFF,
        command,
      ).toBe(true);
    }
  });

  it("states that the base stack keeps it off and answers 404", () => {
    expect(repoFile("docker-compose.prod.yml")).toContain('REMOTE_MCP_ENABLED: "false"');
    expect(repoFile("frontend/scripts/start-frontend.sh")).toContain(
      'MCP_UPSTREAM_URL="${MCP_UPSTREAM_URL:-$BACKEND_URL}"',
    );
    expect(renderSection(SLUG).text).toContain("404");
  });

  it("requires exactly the variables Compose and the backend refuse to start without", () => {
    const overlay = repoFile("docker-compose.remote-mcp.yml");
    expect(overlay).toContain("${BACKPLANE_URL:?");
    expect(overlay).toContain("${REMOTE_MCP_SERVICE_SECRET:?");
    expect(repoFile("backend/app/core/remote_mcp.py")).toContain(
      "MIN_SERVICE_SECRET_LENGTH = 32",
    );

    const { text, commandLines } = renderSection(SLUG);
    for (const variable of [
      "BACKPLANE_URL",
      "REMOTE_MCP_SERVICE_SECRET",
      "OAUTH_STATE_SIGNING_KEY",
    ]) {
      expect(text, variable).toContain(variable);
    }
    expect(text).toMatch(/at least 32 characters/);
    expect(commandLines.some((line) => line.startsWith("openssl rand -hex 32"))).toBe(true);
  });

  it("quotes the startup refusal the backend actually logs", () => {
    const refusal = "Refusing to start: REMOTE_MCP_ENABLED is on";
    expect(repoFile("backend/app/main.py")).toContain(refusal);
    expect(renderSection(SLUG).text).toContain(refusal);
  });

  it("lists the public paths the edge serves and the private ones it refuses", () => {
    const nginx = repoFile("frontend/nginx.conf");
    expect(nginx).toContain("location = /mcp {");
    expect(nginx).toContain("location ^~ /.well-known/oauth- {");
    expect(nginx).toMatch(/location \^~ \/api\/internal\/ \{\s*return 404;/);
    expect(nginx).toMatch(/location \^~ \/api\/delegated\/ \{\s*return 404;/);
    const mcpLocationStart = nginx.indexOf("location = /mcp {");
    const mcpLocation = nginx.slice(
      mcpLocationStart,
      nginx.indexOf("\n    }\n", mcpLocationStart),
    );
    expect(mcpLocation).toContain("proxy_buffering off;");
    expect(mcpLocation).toContain("proxy_read_timeout 300s;");

    const { text } = renderSection(SLUG);
    for (const path of [
      "/mcp",
      "/.well-known/oauth-authorization-server",
      "/.well-known/oauth-protected-resource/mcp",
      "/api/mcp/oauth/authorize",
      "/api/mcp/oauth/token",
      "/api/mcp/oauth/revoke",
      "/-/connect",
      "/api/internal/",
      "/api/delegated/",
    ]) {
      expect(text, path).toContain(path);
    }
    expect(text).toMatch(/300 seconds/);
  });

  it("verifies with requests whose answers the service guarantees", () => {
    expect(repoFile("docker-compose.remote-mcp.yml")).toContain("error.code == 401");

    const { commandLines, text } = renderSection(SLUG);
    expect(commandLines).toContain(
      "curl https://backplane.example.com/.well-known/oauth-protected-resource/mcp",
    );
    expect(commandLines).toContain("curl -i -X POST https://backplane.example.com/mcp");
    // POST is the only method /mcp serves; anything else answers 405 once authorized.
    const resourceRequests = commandLines.filter((command) =>
      /^curl .*https:\/\/[^/\s]+\/mcp$/.test(command),
    );
    expect(resourceRequests.length).toBeGreaterThan(0);
    for (const line of resourceRequests) {
      expect(line, line).toContain("-X POST");
    }
    expect(commandLines).toContain(`${WITH_OVERLAY} ps`);
    expect(text).toContain("401");
    expect(text).toContain("WWW-Authenticate");
    expect(text).toContain("resource_metadata=");
  });

  it("documents client registration as the backend advertises it", () => {
    const metadata = repoFile("backend/app/services/mcp_oauth/metadata.py");
    expect(metadata).toContain('"client_id_metadata_document_supported": True');
    expect(metadata).not.toContain('"registration_endpoint"');

    const { text } = renderSection(SLUG);
    expect(text).toContain("Client ID Metadata Document");
    expect(text).toMatch(/dynamic (?:client )?registration is not offered/i);
    expect(text).toMatch(/pre-registered client id is not supported/i);
  });

  it("wires the service outside Compose with the variables it reads", () => {
    expect(repoFile("mcp-server/pyproject.toml")).toContain(
      'backplane-mcp-remote = "valaris_mcp.remote:main"',
    );
    const service = repoFile("mcp-server/src/valaris_mcp/remote.py");
    for (const variable of ["BACKPLANE_URL", "VALARIS_API_URL", "REMOTE_MCP_SERVICE_SECRET"]) {
      expect(service, variable).toContain(`"${variable}"`);
    }
    expect(service).toContain('os.environ.get("MCP_PORT", "8001")');

    const { code, text } = renderSection(SLUG);
    const wiring = code.find((block) => block.includes("REMOTE_MCP_ENABLED=true"));
    expect(wiring, "Copyable outside-Compose environment").toBeDefined();
    for (const variable of [
      "FRONTEND_URL=",
      "BACKPLANE_URL=",
      "VALARIS_API_URL=",
      "REMOTE_MCP_SERVICE_SECRET=",
      "MCP_PORT=8001",
    ]) {
      expect(wiring, variable).toContain(variable);
    }
    expect(text).toContain("backplane-mcp-remote");
  });

  it("sends a return to an older release through the backup, not through old source", () => {
    const { container, text } = renderSection(SLUG);
    expect(text).toMatch(/pre-upgrade backup/);
    expect(
      [...container.querySelectorAll("a[href]")].map((link) => link.getAttribute("href")),
    ).toContain("../documentation/upgrading-backplane");
    expect(text).not.toMatch(/nothing needs (?:to be )?delet/i);
  });

  describe.each(SUPPORTED_LANGUAGES)("%s guidance for an .env from before this release", (locale) => {
    const composeRefusal = "required variable REMOTE_MCP_SERVICE_SECRET is missing a value";

    it("quotes the refusal Compose prints for the missing secret", () => {
      expect(repoFile("docker-compose.remote-mcp.yml")).toContain(
        "REMOTE_MCP_SERVICE_SECRET is required for the remote MCP. Generate one with 'openssl rand -hex 32'",
      );
      const { container } = renderSection(SLUG, locale);
      expect(sectionBlock(container, "upgrade")).toContain(composeRefusal);
      expect(sectionBlock(container, "troubleshooting")).toContain(composeRefusal);
    });

    it("adds the secret line without duplicating one that exists", () => {
      const { commandLines, container } = renderSection(SLUG, locale);
      expect(commandLines).toContain("grep -q '^REMOTE_MCP_SERVICE_SECRET=' .env ||");
      expect(sectionBlock(container, "upgrade")).toContain("REMOTE_MCP_SERVICE_SECRET");
    });
  });

  it("pins what agents get when the backend cannot judge a token", () => {
    const service = repoFile("mcp-server/src/valaris_mcp/remote.py");
    expect(service).toContain('cls(503, "temporarily_unavailable", UNAVAILABLE_RETRY_AFTER_SECONDS)');
    expect(service).toContain('cls(429, "rate_limited", retry_after)');
    expect(service).toContain('headers={"Retry-After": str(self.retry_after_seconds)}');
    expect(service).toMatch(
      /"remote mcp: backend unreachable \(%s\)"[^\n]*\n\s*raise TokenUnverifiable\.unavailable\(\)/,
    );
    expect(service).toMatch(
      /"remote mcp: backend answered HTTP %d"[^\n]*\n\s*raise TokenUnverifiable\.unavailable\(\)/,
    );
    expect(service).toMatch(
      /"remote mcp: backend rate-limited token checks"\)\s*raise TokenUnverifiable\.busy\(/,
    );
  });

  describe.each(SUPPORTED_LANGUAGES)("%s troubleshooting for token checks", (locale) => {
    it("separates a backend without a verdict (503, 429) from a refused token (401)", () => {
      const trouble = sectionBlock(renderSection(SLUG, locale).container, "troubleshooting");
      for (const token of [
        "503",
        "temporarily_unavailable",
        "429",
        "rate_limited",
        "Retry-After",
        "401 invalid_token",
        "remote mcp: backend unreachable",
        "remote mcp: backend answered HTTP 401",
        "remote mcp: backend answered HTTP 404",
        "remote mcp: backend rate-limited token checks",
      ]) {
        expect(trouble, token).toContain(token);
      }
    });

    it("never says a mismatched service secret gives agents 401", () => {
      const { container } = renderSection(SLUG, locale);
      const mentions = [...container.querySelectorAll("li, p")].filter((node) =>
        (node.textContent ?? "").includes("backend answered HTTP 401"),
      );
      expect(mentions.length).toBeGreaterThan(0);
      for (const node of mentions) {
        const rest = (node.textContent ?? "").replaceAll("backend answered HTTP 401", "");
        expect(rest).not.toMatch(/\b401\b/);
      }
    });
  });

  it("says a base-command upgrade keeps working and leaves the remote MCP off", () => {
    const upgrade = sectionBlock(renderSection(SLUG).container, "upgrade");
    expect(upgrade).toMatch(/before this release/i);
    expect(upgrade).toMatch(/base command[^.]*unchanged[^.]*stays off/i);
  });

  it.each(SUPPORTED_LANGUAGES)("renders %s completely and without em or en dashes", (locale) => {
    const { status, text } = renderSection(SLUG, locale);
    expect(status).toBe(locale === "en" ? "source" : "translated");
    expect(text).not.toContain(EM_DASH);
    expect(text).not.toContain(EN_DASH);
  });

  describe("what a connection can do", () => {
    // The 16 remote tools, by the scope that unlocks them. The card tools
    // arrive in the backend policy with card writes (cards:write).
    const DOCUMENTED_TOOLS: Record<string, string[]> = {
      "boards:read": [
        "whoami",
        "list_workspaces",
        "list_boards",
        "get_board",
        "search_cards",
        "get_card",
        "list_notes",
        "get_note",
      ],
      "notes:write": ["create_note"],
      "cards:write": ["create_card", "update_card", "move_card", "add_card_participant"],
      "resolution:read": ["get_my_resolution_center"],
      "decisions:request": ["request_decision", "get_decision_request"],
    };
    const SCOPE_CONSTANTS: Record<string, string> = {
      BOARDS_READ: "boards:read",
      NOTES_WRITE: "notes:write",
      CARDS_WRITE: "cards:write",
      RESOLUTION_READ: "resolution:read",
      DECISIONS_REQUEST: "decisions:request",
    };

    function toolTable(container: HTMLElement) {
      const table = sectionNodes(container, "what-a-connection-can-do")
        .map((node) => node.querySelector("table"))
        .find((found) => found !== null);
      expect(table, "Table of scopes and remote tools").toBeDefined();
      return Object.fromEntries(
        [...table!.querySelectorAll("tbody tr")].map((row) => {
          const [, scopeCell, toolsCell] = [...row.querySelectorAll("td")];
          return [
            scopeCell?.textContent?.trim() ?? "",
            [...(toolsCell?.querySelectorAll("code") ?? [])].map((code) => code.textContent ?? ""),
          ];
        }),
      );
    }

    it.each(SUPPORTED_LANGUAGES)("%s lists the five scopes and the 16 remote tools", (locale) => {
      const tools = toolTable(renderSection(SLUG, locale).container);
      expect(tools).toEqual(DOCUMENTED_TOOLS);
      expect(Object.values(tools).flat()).toHaveLength(16);
    });

    it("documents every delegated operation the backend allows, under its scope", () => {
      const policy = repoFile("backend/app/services/mcp_oauth/policy.py");
      // The formatter wraps a long declaration over several lines.
      const operations = [...policy.matchAll(/DelegatedOperation\(\s*"(\w+)",\s*scopes\.(\w+),?\s*\)/g)];
      expect(operations.length).toBeGreaterThanOrEqual(9);
      expect(operations, "every declared operation is read").toHaveLength(
        policy.match(/=\s*DelegatedOperation\(/g)?.length ?? 0,
      );
      for (const [, operation, scopeConstant] of operations) {
        const scope = SCOPE_CONSTANTS[scopeConstant!];
        expect(scope, `${operation} uses an undocumented scope ${scopeConstant}`).toBeDefined();
        expect(DOCUMENTED_TOOLS[scope!], operation).toContain(operation);
      }
    });

    it("explains several workspaces, All boards and what stays with people", () => {
      const block = sectionBlock(renderSection(SLUG).container, "what-a-connection-can-do");
      expect(block).toMatch(/several workspaces/);
      expect(block).toMatch(/All boards also covers boards created there later, without asking the person again/);
      expect(block).toMatch(/Connected agents in the account menu/);
      expect(block).toMatch(/role allows/);
      expect(block).toMatch(/deleting anything, changing columns and boards, runs and approvals/);
      expect(block).toMatch(/Moving accepted work to Done stays with people/);
    });

    it("says reading the resolution center is read only, for every role, and that tracking and closing asks stays in Backplane", () => {
      const block = sectionBlock(renderSection(SLUG).container, "what-a-connection-can-do");
      expect(block).toMatch(/resolution center is read only/i);
      expect(block).toMatch(/whatever the person's role/);
      expect(block).toMatch(/only in the connection's workspaces and boards/);
      expect(block).toMatch(/belong to no board[^.]*left out/);
      expect(block).toMatch(/tracking an ask, closing it and deciding an approval stay in Backplane/i);
    });

    it("says what asking for decisions allows, who answers, and how a connection made earlier gets it", () => {
      const { container } = renderSection(SLUG);
      const block = sectionBlock(container, "what-a-connection-can-do");
      expect(block).toMatch(/as the person, in one call and with no confirmation in Backplane/);
      expect(block).toMatch(/records that the person's agent sent it and through which connection/);
      expect(block).toMatch(/own agent may also ask that same person/);
      expect(block).toMatch(/Only the person asked can answer, signed in to Backplane: no connection or API key answers, declines or closes a request/);
      expect(block).toMatch(/approves nothing and starts no work/);
      expect(block).toMatch(
        /the person asked sees that too: the request shows that the person's agent asked and the name of the connection it used/,
      );
      expect(block).toMatch(
        /Every request over a connection carries a request id, client_request_id, so a retry returns the same request and the person is notified once/,
      );
      expect(block).toMatch(/only on cards, and on notes that are on a card, of the boards the connection reaches/);
      expect(block).toMatch(
        /a board note that is on no card, or about a workspace note, stay in the app and with a personal API key/,
      );
      expect(block).toMatch(/sends only where the person's role allows changes/);
      expect(block).toMatch(/resolution:read without it stays read only and shows no decision requests/);
      expect(block).toMatch(/Connected agents in the account menu, chooses Edit access and ticks Ask for decisions as you/);
      const permissionLabel = JSON.parse(repoFile("frontend/src/i18n/locales/en.json")).mcpConnect
        .requestDecisions as string;
      expect(block).toContain(permissionLabel);
    });
  });

  describe.each(SUPPORTED_LANGUAGES)("%s cross-links", (locale) => {
    it.each([
      "install-with-docker-compose",
      "securing-a-self-hosted-deployment",
      "upgrading-backplane",
      "installing-the-mcp-server",
    ])("%s points operators to the section in prose without em dashes", (slug) => {
      const { container } = renderSection(slug, locale);
      const links = [...container.querySelectorAll<HTMLAnchorElement>("a[href]")].filter(
        (link) => link.getAttribute("href")?.startsWith(SECTION_HREF),
      );
      expect(links.length, `${locale}:${slug}`).toBeGreaterThan(0);
      for (const link of links) {
        expect(link.closest("p")?.textContent ?? "").not.toContain(EM_DASH);
      }
    });
  });
});
