// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package workloop

import (
	"context"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/Valaris-Studio/backplane/runner/internal/llm"
	"github.com/Valaris-Studio/backplane/runner/internal/valaris"
)

// SKX-8: Codex's skills root is one named setting. It defaults to
// .codex/skills (today's behaviour) and can be switched to .agents/skills.
// Codex does not merge same-name skills — it lists both and spends its skills
// context budget twice — so a working dir must never carry a managed skill
// under both roots. On a switch the runner removes what IT materialized under
// the other root, using that root's marker, and nothing else.

const (
	skx8CodexDefaultRoot = ".codex/skills"
	skx8CodexAgentsRoot  = ".agents/skills"
)

// skx8CodexWithSkillsRoot builds the real Codex provider with its skills-root
// setting applied.
func skx8CodexWithSkillsRoot(t *testing.T, skillsRoot string) *llm.CodexCLI {
	t.Helper()
	codex := llm.NewCodexCLI()
	codex.SkillsRoot = skillsRoot
	return codex
}

func skx8AssertPathAbsent(t *testing.T, path, why string) {
	t.Helper()
	if _, err := os.Lstat(path); !os.IsNotExist(err) {
		t.Errorf("%s: %s exists (err=%v)", why, path, err)
	}
}

func TestLoopSkills_CodexDefaultRootIsCodexSkillsOnly(t *testing.T) {
	f := newSkx8LoopFixture(t, llm.NewCodexCLI())

	f.iterate(t, "alpha")

	skx8AssertSkillPresent(t, f.workDir, skx8CodexDefaultRoot, "alpha")
	skx8AssertManaged(t, f.workDir, skx8CodexDefaultRoot, "alpha")
	skx8AssertPathAbsent(t, filepath.Join(f.workDir, ".agents"), "default Codex root must not also write .agents")
	skx8AssertPathAbsent(t, filepath.Join(f.workDir, ".claude"), "a Codex run must not write Claude's root")
}

func TestLoopSkills_CodexSwitchedRootIsAgentsSkillsOnly(t *testing.T) {
	f := newSkx8LoopFixture(t, skx8CodexWithSkillsRoot(t, skx8CodexAgentsRoot))

	f.iterate(t, "alpha")

	skx8AssertSkillPresent(t, f.workDir, skx8CodexAgentsRoot, "alpha")
	skx8AssertManaged(t, f.workDir, skx8CodexAgentsRoot, "alpha")
	skx8AssertPathAbsent(t, filepath.Join(f.workDir, ".codex"), "switched Codex root must not also write .codex")
}

func TestLoopSkills_CodexRootSwitchRemovesManagedEntriesUnderTheOldRoot(t *testing.T) {
	directions := []struct {
		name    string
		oldRoot string
		newRoot string
	}{
		{"default to agents", skx8CodexDefaultRoot, skx8CodexAgentsRoot},
		{"agents back to default", skx8CodexAgentsRoot, skx8CodexDefaultRoot},
	}
	for _, direction := range directions {
		t.Run(direction.name, func(t *testing.T) {
			before := newSkx8LoopFixture(t, skx8CodexWithSkillsRoot(t, direction.oldRoot))
			workDir := before.workDir
			oldRootDir := filepath.Join(workDir, filepath.FromSlash(direction.oldRoot))
			userSkill := filepath.Join(oldRootDir, "my-own", "SKILL.md")
			looseFile := filepath.Join(oldRootDir, "NOTES.md")
			skx8WriteFile(t, userSkill, "# Mine\n")
			skx8WriteFile(t, looseFile, "hand-written notes\n")

			before.iterate(t, "alpha", "beta")
			skx8AssertManaged(t, workDir, direction.oldRoot, "alpha", "beta")

			// The same long-lived loop working dir, relaunched after the
			// operator changed the setting. beta was also unbound meanwhile.
			after := newSkx8LoopFixture(t, skx8CodexWithSkillsRoot(t, direction.newRoot))
			after.workDir = workDir
			after.iterate(t, "alpha")

			skx8AssertSkillPresent(t, workDir, direction.newRoot, "alpha")
			skx8AssertManaged(t, workDir, direction.newRoot, "alpha")
			skx8AssertSkillAbsent(t, workDir, direction.newRoot, "beta")

			// Never both: nothing the runner materialized survives under the old root.
			skx8AssertSkillAbsent(t, workDir, direction.oldRoot, "alpha")
			skx8AssertSkillAbsent(t, workDir, direction.oldRoot, "beta")
			skx8AssertManaged(t, workDir, direction.oldRoot)

			// Limited to managed entries: the old root's hand-made content stays.
			skx8AssertFileContent(t, userSkill, "# Mine\n", "user-created skill under the old root")
			skx8AssertFileContent(t, looseFile, "hand-written notes\n", "loose file under the old root")
		})
	}
}

func TestLoopSkills_CodexRootSwitchCleansOldRootEvenWithNothingBound(t *testing.T) {
	before := newSkx8LoopFixture(t, skx8CodexWithSkillsRoot(t, skx8CodexDefaultRoot))
	before.iterate(t, "alpha")

	after := newSkx8LoopFixture(t, skx8CodexWithSkillsRoot(t, skx8CodexAgentsRoot))
	after.workDir = before.workDir
	after.iterate(t)

	skx8AssertSkillAbsent(t, before.workDir, skx8CodexDefaultRoot, "alpha")
	skx8AssertPathAbsent(t, filepath.Join(before.workDir, ".agents", "skills", "alpha"),
		"an empty effective set must not materialize anything under the new root")
}

func TestLoopSkills_CodexRootSwitchLeavesUnmarkedOldRootAlone(t *testing.T) {
	// The old root holds directories but no marker (a runner from before the
	// marker wrote them, or a person did). Nothing proves ownership, so the
	// switch removes none of it — ruling 2 wins over "never both" here.
	workDir := t.TempDir()
	unmarked := filepath.Join(workDir, ".codex", "skills", "alpha", "SKILL.md")
	skx8WriteFile(t, unmarked, "no marker vouches for this\n")

	f := newSkx8LoopFixture(t, skx8CodexWithSkillsRoot(t, skx8CodexAgentsRoot))
	f.workDir = workDir
	f.iterate(t, "alpha")

	skx8AssertSkillPresent(t, workDir, skx8CodexAgentsRoot, "alpha")
	skx8AssertFileContent(t, unmarked, "no marker vouches for this\n", "unmarked directory under the old root")
}

func TestLoopSkills_ClaudeIgnoresTheCodexSetting(t *testing.T) {
	// Claude Code does not read .agents/skills, and a Claude session has no
	// business reconciling Codex's roots.
	codexRun := newSkx8LoopFixture(t, llm.NewCodexCLI())
	codexRun.iterate(t, "alpha")
	codexTreeBefore := skx8TreeSnapshot(t, filepath.Join(codexRun.workDir, ".codex"))

	claudeRun := newSkx8LoopFixture(t, llm.NewClaudeCLI())
	claudeRun.workDir = codexRun.workDir
	claudeRun.iterate(t, "alpha")

	skx8AssertSkillPresent(t, claudeRun.workDir, skx8ClaudeRoot, "alpha")
	skx8AssertManaged(t, claudeRun.workDir, skx8ClaudeRoot, "alpha")
	skx8AssertPathAbsent(t, filepath.Join(claudeRun.workDir, ".agents"), "a Claude run must never write .agents")
	if got := skx8TreeSnapshot(t, filepath.Join(codexRun.workDir, ".codex")); !reflect.DeepEqual(got, codexTreeBefore) {
		t.Errorf("a Claude run changed Codex's skills tree:\n got %v\nwant %v", got, codexTreeBefore)
	}
}

func TestKindSkillsSetup_CodexSwitchedRootMaterializesAndExcludesAgentsSkills(t *testing.T) {
	srv, _ := skillsServer(t)
	loop := newLoopForKindTest(t, srv.URL)
	loop.provider = skx8CodexWithSkillsRoot(t, skx8CodexAgentsRoot)
	repoDir := initGitRepo(t)

	manifest := []valaris.AssignmentSkill{{Slug: "house-style", Version: 2, ContentHash: "hash-k"}}
	ws := skillsWalkState(t, loop, repoDir, manifest)
	if _, _, err := lifecycleSkillsSetup(context.Background(), ws, skillsStep()); err != nil {
		t.Fatalf("skills_setup: %v", err)
	}

	skx8AssertSkillPresent(t, repoDir, skx8CodexAgentsRoot, "house-style")
	skx8AssertPathAbsent(t, filepath.Join(repoDir, ".codex"), "switched Codex root must not also write .codex")

	exclude, err := os.ReadFile(filepath.Join(repoDir, ".git", "info", "exclude"))
	if err != nil {
		t.Fatalf("reading .git/info/exclude: %v", err)
	}
	if !strings.Contains(string(exclude), ".agents/skills/") {
		t.Errorf(".git/info/exclude = %q, want the switched root excluded", exclude)
	}
	if status := gitStatusPorcelain(t, repoDir); status != "" {
		t.Errorf("git status = %q, want the materialized root invisible to git", status)
	}

	wrapped, _ := ws.Get("git_cleanup")
	cleanup, ok := wrapped.(func())
	if !ok {
		t.Fatalf("git_cleanup = %T, want func()", wrapped)
	}
	cleanup()
	skx8AssertPathAbsent(t, filepath.Join(repoDir, ".agents"), "cleanup must remove what the step created")
}

func TestKindSkillsSetup_CodexDefaultRootStaysCodexSkills(t *testing.T) {
	srv, _ := skillsServer(t)
	loop := newLoopForKindTest(t, srv.URL)
	loop.provider = llm.NewCodexCLI()
	repoDir := initGitRepo(t)

	manifest := []valaris.AssignmentSkill{{Slug: "house-style", Version: 2, ContentHash: "hash-k"}}
	ws := skillsWalkState(t, loop, repoDir, manifest)
	if _, _, err := lifecycleSkillsSetup(context.Background(), ws, skillsStep()); err != nil {
		t.Fatalf("skills_setup: %v", err)
	}

	skx8AssertSkillPresent(t, repoDir, skx8CodexDefaultRoot, "house-style")
	skx8AssertPathAbsent(t, filepath.Join(repoDir, ".agents"), "default Codex root must not also write .agents")
}
