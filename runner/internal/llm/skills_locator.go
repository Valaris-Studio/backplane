// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package llm

import "github.com/Valaris-Studio/backplane/runner/internal/codexskills"

// SkillsLocator is the optional capability of naming where, inside its working
// directory, a coding agent discovers skills. The runner copies published skill
// files there and lets the agent find them on its own — it never reads a skill
// body or injects one into a prompt.
//
// The path must be INSIDE the working dir: Codex ignores ContextDirs entirely,
// so an out-of-tree location would be invisible to it. A provider with no
// documented discovery convention simply does not implement this, and the
// runner skips materialization rather than writing files nothing will read.
type SkillsLocator interface {
	Provider
	SkillsRelDir() string
}

// SkillsRelDir reports Claude Code's project-scoped skills directory.
func (c *ClaudeCLI) SkillsRelDir() string { return ".claude/skills" }

// SkillsRootSwitcher is the optional capability of a provider whose skills
// directory is a setting. RetiredSkillsRelDirs names the directories another
// value of that setting would have used, so the runner can clear what it
// materialized there: an agent that reads both would list each skill twice.
type SkillsRootSwitcher interface {
	SkillsLocator
	RetiredSkillsRelDirs() []string
}

// SkillsRelDir reports Codex's project-scoped skills directory. The default is
// verified against codex-cli 0.144.1, which discovers <project>/.codex/skills/
// <name>/SKILL.md even when the project is untrusted; .agents/skills is the
// documented root and opt-in until the gated live test has passed. Any other
// SkillsRoot resolves to the default: this is also where the runner deletes.
func (c *CodexCLI) SkillsRelDir() string {
	if c.SkillsRoot == codexskills.AgentsRoot {
		return codexskills.AgentsRoot
	}
	return codexskills.DefaultRoot
}

func (c *CodexCLI) RetiredSkillsRelDirs() []string {
	if c.SkillsRelDir() == codexskills.AgentsRoot {
		return []string{codexskills.DefaultRoot}
	}
	return []string{codexskills.AgentsRoot}
}

var (
	_ SkillsLocator      = (*ClaudeCLI)(nil)
	_ SkillsRootSwitcher = (*CodexCLI)(nil)
)
