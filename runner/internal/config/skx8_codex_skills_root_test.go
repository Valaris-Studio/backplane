// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// SKX-8: llm.codex_skills_root is the one operator-facing name for where the
// runner materializes Codex skills. Unset keeps today's .codex/skills; the
// only other accepted value is .agents/skills. Anything else is refused at
// load, because this path is also where the runner deletes managed entries.

func writeSkx8Config(t *testing.T, llmExtraYAML string) string {
	t.Helper()
	content := `
valaris:
  api_url: "https://valaris.example.com"
  api_key: "vlr_test123"
  workspace_slug: "test-workspace"

llm:
  provider: "codex-cli"
  mcp_config_path: "/opt/backplane/mcp.json"
` + llmExtraYAML + `
git:
  base_dir: "/tmp/repos"
`
	path := filepath.Join(t.TempDir(), "config.yaml")
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestCodexSkillsRoot_UnsetKeepsTodaysDefault(t *testing.T) {
	cfg, err := Load(writeSkx8Config(t, ""))
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	// Empty and the explicit default both mean ".codex/skills" to the provider.
	if got := cfg.LLM.CodexSkillsRoot; got != "" && got != ".codex/skills" {
		t.Errorf("LLM.CodexSkillsRoot = %q with the key unset, want the .codex/skills default", got)
	}
}

func TestCodexSkillsRoot_AcceptsTheTwoKnownRoots(t *testing.T) {
	for _, root := range []string{".codex/skills", ".agents/skills"} {
		cfg, err := Load(writeSkx8Config(t, `  codex_skills_root: "`+root+`"`))
		if err != nil {
			t.Errorf("Load with codex_skills_root=%q: %v", root, err)
			continue
		}
		if got := cfg.LLM.CodexSkillsRoot; got != root {
			t.Errorf("LLM.CodexSkillsRoot = %q, want %q", got, root)
		}
	}
}

func TestCodexSkillsRoot_RejectsAnyOtherPath(t *testing.T) {
	for _, unsupported := range []string{
		"../outside",
		"/etc/codex/skills",
		".claude/skills",
		".agents",
		".agents/skills/../../..",
		".codex/skills,.agents/skills",
	} {
		_, err := Load(writeSkx8Config(t, `  codex_skills_root: "`+unsupported+`"`))
		if err == nil {
			t.Errorf("Load accepted codex_skills_root=%q, want a validation error", unsupported)
			continue
		}
		if !strings.Contains(err.Error(), "codex_skills_root") {
			t.Errorf("codex_skills_root=%q: error = %v, want it to name the setting", unsupported, err)
		}
	}
}
