// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package llm

import "testing"

// SKX-8: where Codex's skills are materialized is one named setting,
// CodexCLI.SkillsRoot. Unset keeps .codex/skills — the only root verified
// live on the pinned CLI so far. .agents/skills is the documented root and
// the switch target; the default does not move until the gated live test
// (skx8_codex_agents_skills_live_integration_test.go) has passed and that
// pass is recorded.

func TestCodexCLI_SkillsRootDefaultsToCodexSkills(t *testing.T) {
	if got := NewCodexCLI().SkillsRelDir(); got != ".codex/skills" {
		t.Errorf("NewCodexCLI().SkillsRelDir() = %q, want .codex/skills (the default must not flip in this change)", got)
	}
	if got := (&CodexCLI{CodexBin: "codex"}).SkillsRelDir(); got != ".codex/skills" {
		t.Errorf("zero-value SkillsRoot: SkillsRelDir() = %q, want .codex/skills", got)
	}
	if got := (&CodexCLI{SkillsRoot: ".codex/skills"}).SkillsRelDir(); got != ".codex/skills" {
		t.Errorf("explicit default: SkillsRelDir() = %q, want .codex/skills", got)
	}
}

func TestCodexCLI_SkillsRootSwitchesToAgentsSkills(t *testing.T) {
	codex := NewCodexCLI()
	codex.SkillsRoot = ".agents/skills"

	if got := codex.SkillsRelDir(); got != ".agents/skills" {
		t.Errorf("SkillsRelDir() = %q, want .agents/skills", got)
	}
	// One root per provider instance is what makes "never both" hold: the
	// locator contract is a single directory, not a list.
	var locator SkillsLocator = codex
	if got := locator.SkillsRelDir(); got != ".agents/skills" {
		t.Errorf("through SkillsLocator: SkillsRelDir() = %q, want .agents/skills", got)
	}
}

func TestCodexCLI_SkillsRootRejectsAnythingButTheTwoKnownRoots(t *testing.T) {
	// The root decides where the runner writes AND where it deletes managed
	// entries, so a typo or a traversal must land on the safe default rather
	// than on a directory Codex never reads or one outside the working dir.
	for _, unsupported := range []string{
		"../outside",
		"/etc/codex/skills",
		".claude/skills",
		".agents",
		".agents/skills/",
		".agents/skills/../../..",
		"agents/skills",
		".",
		" ",
	} {
		if got := (&CodexCLI{SkillsRoot: unsupported}).SkillsRelDir(); got != ".codex/skills" {
			t.Errorf("SkillsRoot %q: SkillsRelDir() = %q, want the .codex/skills default", unsupported, got)
		}
	}
}

func TestClaudeCLI_SkillsRelDirUnaffectedByCodexSetting(t *testing.T) {
	// Claude Code reads only .claude/skills; it has no switch.
	if got := NewClaudeCLI().SkillsRelDir(); got != ".claude/skills" {
		t.Errorf("ClaudeCLI.SkillsRelDir() = %q, want .claude/skills", got)
	}
}
