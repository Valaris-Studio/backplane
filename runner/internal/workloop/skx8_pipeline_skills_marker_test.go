// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package workloop

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/Valaris-Studio/backplane/runner/internal/llm"
	"github.com/Valaris-Studio/backplane/runner/internal/valaris"
)

// SKX-8 in pipeline mode: the marker is written here too (it is what records
// "this runner materialized these"), it is invisible to git like the skill
// directories are, and the step's own cleanup takes it away again. Removal of
// skills that left the effective set stays a loop-mode behaviour — pipeline
// mode keeps the cleanup it already has (coordinator ruling 3).

func skx8RunSkillsSetup(t *testing.T, loop *Loop, repoDir string, slugs ...string) func() {
	t.Helper()
	manifest := make([]valaris.AssignmentSkill, 0, len(slugs))
	for _, slug := range slugs {
		// skillsServer serves every slug at version 2 / hash-k.
		manifest = append(manifest, valaris.AssignmentSkill{Slug: slug, Version: 2, ContentHash: "hash-k"})
	}
	ws := skillsWalkState(t, loop, repoDir, manifest)
	if _, _, err := lifecycleSkillsSetup(context.Background(), ws, skillsStep()); err != nil {
		t.Fatalf("skills_setup: %v", err)
	}
	wrapped, _ := ws.Get("git_cleanup")
	cleanup, ok := wrapped.(func())
	if !ok {
		t.Fatalf("git_cleanup = %T, want func()", wrapped)
	}
	return cleanup
}

func TestKindSkillsSetup_WritesMarkerInvisibleToGit(t *testing.T) {
	srv, _ := skillsServer(t)
	loop := newLoopForKindTest(t, srv.URL)
	loop.provider = llm.NewClaudeCLI()
	repoDir := initGitRepo(t)
	gitCommitAll(t, repoDir)

	skx8RunSkillsSetup(t, loop, repoDir, "house-style")

	marker := skx8ReadMarker(t, repoDir, skx8ClaudeRoot)
	if len(marker.Skills) != 1 {
		t.Fatalf("marker lists %+v, want the one materialized skill", marker.Skills)
	}
	if got := marker.Skills[0]; got.Slug != "house-style" || got.Version != 2 || got.ContentHash != "hash-k" {
		t.Errorf("marker entry = %+v, want house-style v2 hash-k", got)
	}
	// An implementer's `git add -A` must not be able to pick the marker up.
	if status := gitStatusPorcelain(t, repoDir); status != "" {
		t.Errorf("git status = %q, want the marker and skills invisible to git", status)
	}
}

func TestKindSkillsSetup_CleanupRemovesTheMarkerItWrote(t *testing.T) {
	srv, _ := skillsServer(t)
	loop := newLoopForKindTest(t, srv.URL)
	loop.provider = llm.NewClaudeCLI()
	repoDir := initGitRepo(t)

	cleanup := skx8RunSkillsSetup(t, loop, repoDir, "house-style")
	if _, err := os.Stat(skx8MarkerPath(repoDir, skx8ClaudeRoot)); err != nil {
		t.Fatalf("no marker was written, so its cleanup cannot be judged: %v", err)
	}

	cleanup()

	if _, err := os.Stat(filepath.Join(repoDir, ".claude")); !os.IsNotExist(err) {
		t.Errorf(".claude scaffolding survived cleanup (err=%v) — a leftover marker keeps the root alive", err)
	}
}

func TestKindSkillsSetup_CleanupKeepsTrackedSiblingAndDropsMarker(t *testing.T) {
	srv, _ := skillsServer(t)
	loop := newLoopForKindTest(t, srv.URL)
	loop.provider = llm.NewClaudeCLI()
	repoDir := initGitRepo(t)
	tracked := filepath.Join(repoDir, ".claude", "skills", "projskill", "SKILL.md")
	skx8WriteFile(t, tracked, "PROJECT SKILL\n")
	gitCommitAll(t, repoDir)

	cleanup := skx8RunSkillsSetup(t, loop, repoDir, "house-style")
	if _, err := os.Stat(skx8MarkerPath(repoDir, skx8ClaudeRoot)); err != nil {
		t.Fatalf("no marker was written, so its cleanup cannot be judged: %v", err)
	}

	cleanup()

	skx8AssertFileContent(t, tracked, "PROJECT SKILL\n", "tracked project skill")
	if _, err := os.Stat(skx8MarkerPath(repoDir, skx8ClaudeRoot)); !os.IsNotExist(err) {
		t.Errorf("marker survived cleanup next to a tracked sibling (err=%v)", err)
	}
	if status := gitStatusPorcelain(t, repoDir); status != "" {
		t.Errorf("git status after cleanup = %q, want clean", status)
	}
}

func TestKindSkillsSetup_DoesNotReconcileAgainstASmallerManifest(t *testing.T) {
	// Pin for ruling 3. A previous card's skill left behind (its cleanup never
	// ran) is not this step's to delete just because the next card's manifest
	// is smaller — reconciliation against the effective set is loop mode only.
	srv, _ := skillsServer(t)
	loop := newLoopForKindTest(t, srv.URL)
	loop.provider = llm.NewClaudeCLI()
	repoDir := initGitRepo(t)

	skx8RunSkillsSetup(t, loop, repoDir, "house-style", "left-behind")
	skx8RunSkillsSetup(t, loop, repoDir, "house-style")

	skx8AssertSkillPresent(t, repoDir, skx8ClaudeRoot, "house-style")
	skx8AssertSkillPresent(t, repoDir, skx8ClaudeRoot, "left-behind")
}

func TestKindSkillsSetup_CleanupLeavesUntrackedUserSkillAlone(t *testing.T) {
	// Pin. Same root, not tracked, not ours.
	srv, _ := skillsServer(t)
	loop := newLoopForKindTest(t, srv.URL)
	loop.provider = llm.NewClaudeCLI()
	repoDir := initGitRepo(t)
	userSkill := filepath.Join(repoDir, ".claude", "skills", "my-own", "SKILL.md")
	skx8WriteFile(t, userSkill, "# Mine\n")

	cleanup := skx8RunSkillsSetup(t, loop, repoDir, "house-style")
	cleanup()

	skx8AssertFileContent(t, userSkill, "# Mine\n", "user-created skill")
	skx8AssertSkillAbsent(t, repoDir, skx8ClaudeRoot, "house-style")
}
