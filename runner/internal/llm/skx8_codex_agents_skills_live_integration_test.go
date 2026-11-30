// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

//go:build integration

package llm

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// TestCodexCLI_LiveLoadsSkillFromAgentsSkills is the SKX-8 precondition for
// flipping the Codex skills root: it proves the INSTALLED codex binary loads a
// project skill from <working dir>/.agents/skills, launched exactly the way
// the runner launches it (CodexCLI.Execute: isolated CODEX_HOME, cmd.Dir, no
// OS sandbox) and laid out exactly the way the runner materializes it
// (<SkillsRelDir()>/<slug>/SKILL.md).
//
// The default root stays .codex/skills until this has passed against the
// pinned CLI and that pass is recorded on the card. The repo carries no
// machine-readable Codex pin (0.144.1 lives only in comments and CLAUDE.md),
// so the test logs `codex --version`: the recorded pass must quote that line.
//
// Skipped by default (build tag `integration`). Run OUT OF TREE with:
//
//	go test -tags integration -run TestCodexCLI_LiveLoadsSkillFromAgentsSkills ./internal/llm/
//
// Requires a stock `codex` on PATH, authed (codex login or CODEX_API_KEY).
//
// How loading is observed: Codex puts each discovered skill's name and
// description into the session's initial context. The probe skill's
// description carries a random codeword that exists nowhere else, and the
// SKILL.md body deliberately does not repeat it, so the model can only answer
// with the codeword if Codex itself listed the skill.
func TestCodexCLI_LiveLoadsSkillFromAgentsSkills(t *testing.T) {
	if _, err := exec.LookPath("codex"); err != nil {
		t.Skip("no codex binary on PATH")
	}
	versionLine, err := exec.Command("codex", "--version").Output()
	if err != nil {
		t.Fatalf("codex --version: %v", err)
	}
	t.Logf("LIVE codex version under test: %s", strings.TrimSpace(string(versionLine)))

	layouts := []struct {
		name       string
		skillsRoot string
		asGitRepo  bool
	}{
		// Baseline: today's root. If THIS fails, the probe technique is broken
		// (or the CLI changed), and an .agents/skills failure proves nothing.
		{"baseline .codex/skills, plain dir (loop mode)", ".codex/skills", false},
		{".agents/skills, plain dir (loop mode)", ".agents/skills", false},
		{".agents/skills, git repo (pipeline mode)", ".agents/skills", true},
	}
	for _, layout := range layouts {
		t.Run(layout.name, func(t *testing.T) {
			codex := NewCodexCLI()
			codex.SkillsRoot = layout.skillsRoot
			if got := codex.SkillsRelDir(); got != layout.skillsRoot {
				t.Fatalf("SkillsRelDir() = %q, want %q — the setting under test is not in effect", got, layout.skillsRoot)
			}

			workDir := t.TempDir()
			if layout.asGitRepo {
				initCmd := exec.Command("git", "init")
				initCmd.Dir = workDir
				if out, err := initCmd.CombinedOutput(); err != nil {
					t.Fatalf("git init: %v (%s)", err, out)
				}
			}

			codeword := skx8LiveCodeword(t)
			skillDir := filepath.Join(workDir, filepath.FromSlash(codex.SkillsRelDir()), "backplane-live-probe")
			if err := os.MkdirAll(skillDir, 0o755); err != nil {
				t.Fatal(err)
			}
			skillMD := "---\n" +
				"name: backplane-live-probe\n" +
				"description: Backplane runner discovery probe. Its codeword is " + codeword + ".\n" +
				"---\n\n" +
				"# Backplane live probe\n\n" +
				"This skill exists only to prove skill discovery. It has no instructions.\n"
			if err := os.WriteFile(filepath.Join(skillDir, "SKILL.md"), []byte(skillMD), 0o644); err != nil {
				t.Fatal(err)
			}

			ctx, cancel := context.WithTimeout(context.Background(), 180*time.Second)
			defer cancel()
			res, err := codex.Execute(ctx,
				"Do not run any command and do not read any file. Look only at the skills "+
					"already listed in your instructions. If a skill named backplane-live-probe is "+
					"listed, reply with exactly the codeword from its description and nothing else. "+
					"If no such skill is listed, reply with exactly NOSKILL.",
				Options{WorkingDir: workDir, DangerouslySkipPermissions: true})
			if err != nil {
				t.Fatalf("Execute against real codex: %v", err)
			}
			t.Logf("LIVE codex skills probe: root=%s git_repo=%v output=%q", layout.skillsRoot, layout.asGitRepo, res.Output)

			if !strings.Contains(res.Output, codeword) {
				t.Errorf("codex did not report the probe skill from %s (output=%q) — this CLI does not load skills from that root",
					layout.skillsRoot, res.Output)
			}
		})
	}
}

func skx8LiveCodeword(t *testing.T) string {
	t.Helper()
	nonce := make([]byte, 6)
	if _, err := rand.Read(nonce); err != nil {
		t.Fatal(err)
	}
	return "BPSKX8-" + strings.ToUpper(hex.EncodeToString(nonce))
}
