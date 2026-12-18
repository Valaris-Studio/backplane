// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import { composeMcpUpdatePrompt } from "../mcp-update-handoff";

// What a person pastes to their coding agent when Settings shows that the MCP
// server behind one of their keys is behind the recommended version. English
// whatever the UI locale: the reader is the agent.
const BEHIND = {
  keyName: "Laptop",
  keyPrefix: "vlr_abcd",
  runningVersion: "0.10.4",
  recommendedVersion: "0.10.5",
};

describe("composeMcpUpdatePrompt", () => {
  it("names the key, how to recognise it, and both versions", () => {
    const prompt = composeMcpUpdatePrompt(BEHIND);
    expect(prompt).toContain('"Laptop"');
    expect(prompt).toContain("VALARIS_API_KEY starts with vlr_abcd");
    expect(prompt).toContain("0.10.4");
    expect(prompt).toContain("0.10.5");
  });

  it("says the server is older than the first reporting release when it did not report", () => {
    const prompt = composeMcpUpdatePrompt({ ...BEHIND, runningVersion: null });
    expect(prompt).toMatch(/older than 0\.10\.5/);
    expect(prompt).not.toContain("null");
  });

  it("asks to pin the recommended version in the definition that launches the server", () => {
    const prompt = composeMcpUpdatePrompt(BEHIND);
    expect(prompt).toContain("backplane-mcp==0.10.5");
    expect(prompt).toMatch(/configuration that launches/i);
  });

  it("replaces only the package argument and keeps every other uvx argument", () => {
    const prompt = composeMcpUpdatePrompt(BEHIND);
    expect(prompt).toContain(
      "replace only the backplane-mcp package argument (with or without a version) with backplane-mcp==0.10.5 and keep any other arguments",
    );
    expect(prompt).toContain(`A plain uvx entry's args become ["backplane-mcp==0.10.5"].`);
    expect(prompt).not.toMatch(/the args become/);
  });

  // The wizard falls back to the unpinned package; an update prompt must not,
  // or it would tell the agent to unpin. The row hides its button instead.
  it("never falls back to an unpinned package", () => {
    const prompt = composeMcpUpdatePrompt({ ...BEHIND, recommendedVersion: "0.10.6rc1" });
    expect(prompt).toContain("backplane-mcp==0.10.6rc1");
    expect(prompt).not.toContain('["backplane-mcp"]');
    expect(prompt).not.toMatch(/(with|install) backplane-mcp(?!==)/);
  });

  it("explains which definition wins when two share a server name", () => {
    const prompt = composeMcpUpdatePrompt(BEHIND);
    expect(prompt).toMatch(/share[^.]*server name/i);
    expect(prompt).toContain("`claude mcp get <name>`");
    expect(prompt).toContain("`codex mcp get <name>`");
  });

  it("keeps the environment and toolsets untouched", () => {
    const prompt = composeMcpUpdatePrompt(BEHIND);
    expect(prompt).toMatch(/change nothing else/i);
    expect(prompt).toMatch(/every environment variable/i);
    expect(prompt).toContain("VALARIS_MCP_TOOLSETS");
    expect(prompt).toMatch(/allowlist/i);
  });

  it("ends by sending the person to reconnect and ask the agent in the new session to confirm", () => {
    const lines = composeMcpUpdatePrompt(BEHIND).trim().split("\n");
    expect(lines.at(-1)).toBe(
      "Then tell me to restart or reconnect the MCP server, start a new session, and ask the agent there to call `get_server_info` and confirm that its version is 0.10.5.",
    );
  });

  it("uses no em dash or en dash", () => {
    expect(composeMcpUpdatePrompt(BEHIND)).not.toMatch(/[—–]/);
    expect(composeMcpUpdatePrompt({ ...BEHIND, runningVersion: null })).not.toMatch(/[—–]/);
  });
});
