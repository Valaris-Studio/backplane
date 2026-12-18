// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import {
  composeAgentMessage,
  composeMcpServersJson,
  mcpPackageSpec,
  type HandoffIntent,
} from "../agent-handoff";

// uvx reuses whatever version it cached first, so an unpinned install never
// learns about a newer release. With the instance's recommended version the
// wizard writes `backplane-mcp==<v>` into BOTH artifacts; without one (still
// loading, request failed, or the instance disabled it) both keep the unpinned
// package. The message and the JSON must always name the same package.
const ORIGIN = "https://backplane.example.test";
const API_KEY = "vlr_secret_minted_key";
const INTENTS: HandoffIntent[] = ["interactive", "loops", "runner", "everything"];

function jsonArgs(recommendedVersion?: string | null): string[] {
  const parsed = JSON.parse(
    composeMcpServersJson({ origin: ORIGIN, apiKey: API_KEY, recommendedVersion }),
  ) as { mcpServers: { valaris: { args: string[] } } };
  return parsed.mcpServers.valaris.args;
}

describe("mcpPackageSpec", () => {
  it("pins a recommended release version", () => {
    expect(mcpPackageSpec("0.10.5")).toBe("backplane-mcp==0.10.5");
  });

  it.each([undefined, null, ""])("stays unpinned without a version (%j)", (version) => {
    expect(mcpPackageSpec(version)).toBe("backplane-mcp");
  });

  it.each(["unknown", "0.10.5rc1", "latest", "0.10.5; rm -rf /", "1"])(
    "stays unpinned for a value that is not a release version (%j)",
    (version) => {
      expect(mcpPackageSpec(version)).toBe("backplane-mcp");
    },
  );
});

describe("the handoff with a recommended version", () => {
  it.each(INTENTS)("%s pins the package in the message and the JSON", (intent) => {
    const message = composeAgentMessage({
      origin: ORIGIN,
      apiKey: API_KEY,
      intent,
      recommendedVersion: "0.10.5",
    });
    expect(message).toContain("`uvx backplane-mcp==0.10.5`");
    expect(jsonArgs("0.10.5")).toEqual(["backplane-mcp==0.10.5"]);
  });

  it("tells the agent the version is pinned and Backplane announces newer ones", () => {
    const message = composeAgentMessage({
      origin: ORIGIN,
      apiKey: API_KEY,
      recommendedVersion: "0.10.5",
    });
    expect(message).toMatch(/pinned/i);
    expect(message).toMatch(/Backplane will (say|tell)[^.]*newer/i);
  });

  it.each(INTENTS)("%s still ends with the whoami instruction", (intent) => {
    const lines = composeAgentMessage({
      origin: ORIGIN,
      apiKey: API_KEY,
      intent,
      recommendedVersion: "0.10.5",
    })
      .trim()
      .split("\n");
    expect(lines.at(-1)).toMatch(/`whoami`/);
  });

  it("keeps the key placeholder and the toolsets line", () => {
    const message = composeAgentMessage({
      origin: ORIGIN,
      apiKey: null,
      intent: "loops",
      recommendedVersion: "0.10.5",
    });
    expect(message).toContain("VALARIS_API_KEY=<your API key vlr_…>");
    expect(message.split("\n")).toContain("  VALARIS_MCP_TOOLSETS=default,autonomous-operations");
  });
});

describe("the handoff without a recommended version", () => {
  it.each([undefined, null])("keeps today's unpinned text and args (%j)", (recommendedVersion) => {
    const message = composeAgentMessage({ origin: ORIGIN, apiKey: API_KEY, recommendedVersion });
    expect(message).toContain("`uvx backplane-mcp`");
    expect(message).not.toContain("==");
    expect(message).not.toMatch(/pinned/i);
    expect(jsonArgs(recommendedVersion)).toEqual(["backplane-mcp"]);
  });
});

describe("the message and the JSON agree", () => {
  it.each([undefined, null, "0.10.4", "0.10.5", "not-a-version"])(
    "name the same package for %j",
    (recommendedVersion) => {
      const [packageSpec] = jsonArgs(recommendedVersion);
      const message = composeAgentMessage({ origin: ORIGIN, apiKey: API_KEY, recommendedVersion });
      expect(message).toContain(`\`uvx ${packageSpec}\``);
    },
  );
});
