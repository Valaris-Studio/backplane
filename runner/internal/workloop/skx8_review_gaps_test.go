// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package workloop

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/Valaris-Studio/backplane/runner/internal/llm"
	"github.com/Valaris-Studio/backplane/runner/internal/valaris"
)

// SKX-8 review round: the gaps an independent review found in the first
// implementation. Each section names the rule it pins.

func skx8Git(t *testing.T, dir string, args ...string) string {
	t.Helper()
	cmd := exec.Command("git", args...)
	cmd.Dir = dir
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("git %v: %v (%s)", args, err, out)
	}
	return string(out)
}

func newSkx8LoopFixtureInGitRepo(t *testing.T, provider llm.Provider) *skx8LoopFixture {
	t.Helper()
	f := newSkx8LoopFixture(t, provider)
	f.workDir = initGitRepo(t)
	gitCommitAll(t, f.workDir)
	return f
}

// --- (1) loop reconcile and git --------------------------------------------

func TestLoopSkills_ReconcileNeverDeletesGitTrackedContent(t *testing.T) {
	// A loop working dir can be a repository. Once someone commits a managed
	// skill directory it is project content: an unbind must not turn into a
	// deletion that the next `git add -A` ships. The marker keeps the entry,
	// because the directory the runner wrote is still there.
	f := newSkx8LoopFixtureInGitRepo(t, llm.NewClaudeCLI())

	f.iterate(t, "alpha", "beta")
	skx8Git(t, f.workDir, "add", "-f", ".claude/skills/beta")
	skx8Git(t, f.workDir, "commit", "-m", "adopt beta as a project skill")

	f.iterate(t, "alpha")

	skx8AssertSkillPresent(t, f.workDir, skx8ClaudeRoot, "beta")
	skx8AssertManaged(t, f.workDir, skx8ClaudeRoot, "alpha", "beta")
	if status := gitStatusPorcelain(t, f.workDir); status != "" {
		t.Errorf("git status after the unbind = %q, want the tracked skill untouched", status)
	}

	f.iterate(t)

	skx8AssertSkillAbsent(t, f.workDir, skx8ClaudeRoot, "alpha")
	skx8AssertSkillPresent(t, f.workDir, skx8ClaudeRoot, "beta")
	skx8AssertManaged(t, f.workDir, skx8ClaudeRoot, "beta")
	if status := gitStatusPorcelain(t, f.workDir); status != "" {
		t.Errorf("git status after everything was unbound = %q, want the tracked skill untouched", status)
	}
}

func TestLoopSkills_ReconcileNeverDeletesTrackedContentUnderRetiredCodexRoot(t *testing.T) {
	before := newSkx8LoopFixtureInGitRepo(t, skx8CodexWithSkillsRoot(t, skx8CodexDefaultRoot))
	before.iterate(t, "alpha", "beta")
	skx8Git(t, before.workDir, "add", "-f", ".codex/skills/beta")
	skx8Git(t, before.workDir, "commit", "-m", "adopt beta as a project skill")

	after := newSkx8LoopFixture(t, skx8CodexWithSkillsRoot(t, skx8CodexAgentsRoot))
	after.workDir = before.workDir
	after.iterate(t, "alpha")

	skx8AssertSkillAbsent(t, after.workDir, skx8CodexDefaultRoot, "alpha")
	skx8AssertSkillPresent(t, after.workDir, skx8CodexDefaultRoot, "beta")
	skx8AssertManaged(t, after.workDir, skx8CodexDefaultRoot, "beta")
	if status := gitStatusPorcelain(t, after.workDir); status != "" {
		t.Errorf("git status after the root switch = %q, want the tracked skill untouched", status)
	}
}

func TestLoopSkills_GitRepoWorkDirHidesSkillsAndMarkerFromGit(t *testing.T) {
	providers := map[string]struct {
		provider llm.Provider
		root     string
	}{
		"claude":               {llm.NewClaudeCLI(), skx8ClaudeRoot},
		"codex default root":   {llm.NewCodexCLI(), skx8CodexDefaultRoot},
		"codex .agents/skills": {skx8CodexWithSkillsRoot(t, skx8CodexAgentsRoot), skx8CodexAgentsRoot},
	}
	for name, tc := range providers {
		t.Run(name, func(t *testing.T) {
			f := newSkx8LoopFixtureInGitRepo(t, tc.provider)

			f.iterate(t, "alpha", "beta")

			skx8AssertSkillPresent(t, f.workDir, tc.root, "alpha")
			skx8AssertManaged(t, f.workDir, tc.root, "alpha", "beta")
			if status := gitStatusPorcelain(t, f.workDir); status != "" {
				t.Errorf("git status = %q, want the materialized skills and their marker invisible to git", status)
			}

			f.iterate(t, "alpha")
			if status := gitStatusPorcelain(t, f.workDir); status != "" {
				t.Errorf("git status after an unbind = %q, want it clean", status)
			}
		})
	}
}

func TestLoopSkills_PlainWorkDirGrowsNoGitScaffolding(t *testing.T) {
	// Pin. The usual loop working dir is not a repository. Writing
	// .git/info/exclude into it would fabricate a broken repo there.
	f := newSkx8LoopFixture(t, llm.NewClaudeCLI())

	f.iterate(t, "alpha")
	f.iterate(t)

	skx8AssertPathAbsent(t, filepath.Join(f.workDir, ".git"), "a plain loop working dir must not gain a .git")
}

// --- (2) pipeline partial failure ------------------------------------------

// skx8PartiallyFailingSkillsServer serves every skill except failingSlug,
// whose version fetch answers 500.
func skx8PartiallyFailingSkillsServer(t *testing.T, failingSlug, contentHash string) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if serveDefaultPlatformConfig(w, r) {
			return
		}
		if strings.Contains(r.URL.Path, "/skills/") && strings.Contains(r.URL.Path, "/versions/") {
			if strings.Contains(r.URL.Path, "/skills/"+failingSlug+"/") {
				w.WriteHeader(http.StatusInternalServerError)
				_, _ = w.Write([]byte(`{"detail":"boom"}`))
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"version": 2, "content_hash": contentHash,
				"files": []map[string]any{{"path": "SKILL.md", "content": "# Served\n"}},
			})
			return
		}
		_, _ = w.Write([]byte("{}"))
	}))
	t.Cleanup(srv.Close)
	return srv
}

func TestKindSkillsSetup_PartialFailureLeavesNothingBehind(t *testing.T) {
	// Skill 2 of 3 fails after skill 1 is already on disk. The step fails the
	// card, and the card's worktree is reused: whatever skill 1 left there
	// would ride into the next card, which may not bind it at all.
	const contentHash = "hash-skx8-partial-failure"
	srv := skx8PartiallyFailingSkillsServer(t, "second-broken", contentHash)
	loop := newLoopForKindTest(t, srv.URL)
	loop.provider = llm.NewClaudeCLI()
	repoDir := initGitRepo(t)
	userSkill := filepath.Join(repoDir, ".claude", "skills", "my-own", "SKILL.md")
	skx8WriteFile(t, userSkill, "# Mine\n")

	manifest := []valaris.AssignmentSkill{
		{Slug: "first-ok", Version: 2, ContentHash: contentHash},
		{Slug: "second-broken", Version: 2, ContentHash: contentHash},
		{Slug: "third-ok", Version: 2, ContentHash: contentHash},
	}
	ws := skillsWalkState(t, loop, repoDir, manifest)
	originalCleanupRan := false
	ws.Set("git_cleanup", func() { originalCleanupRan = true })

	_, _, err := lifecycleSkillsSetup(context.Background(), ws, skillsStep())
	if err == nil {
		t.Fatal("skills_setup succeeded although one skill could not be fetched")
	}
	if !strings.Contains(err.Error(), "second-broken") {
		t.Errorf("error = %v, want it to name the failing skill", err)
	}

	// Whether the step undoes its partial work on the spot or leaves it to the
	// walk's cleanup is its choice; after that cleanup nothing may remain.
	if wrapped, ok := ws.Get("git_cleanup"); ok {
		if cleanup, isFunc := wrapped.(func()); isFunc {
			cleanup()
		}
	}

	skx8AssertSkillAbsent(t, repoDir, skx8ClaudeRoot, "first-ok")
	skx8AssertSkillAbsent(t, repoDir, skx8ClaudeRoot, "second-broken")
	skx8AssertSkillAbsent(t, repoDir, skx8ClaudeRoot, "third-ok")
	skx8AssertPathAbsent(t, skx8MarkerPath(repoDir, skx8ClaudeRoot), "a failed step must not leave its marker for the next card")
	skx8AssertFileContent(t, userSkill, "# Mine\n", "user-created skill")
	if !originalCleanupRan {
		t.Error("the git cleanup stashed before the step was lost")
	}
}

func TestKindSkillsSetup_PartialFailurePrunesTheRootItCreated(t *testing.T) {
	const contentHash = "hash-skx8-partial-failure-prune"
	srv := skx8PartiallyFailingSkillsServer(t, "second-broken", contentHash)
	loop := newLoopForKindTest(t, srv.URL)
	loop.provider = llm.NewClaudeCLI()
	repoDir := initGitRepo(t)

	manifest := []valaris.AssignmentSkill{
		{Slug: "first-ok", Version: 2, ContentHash: contentHash},
		{Slug: "second-broken", Version: 2, ContentHash: contentHash},
	}
	ws := skillsWalkState(t, loop, repoDir, manifest)
	if _, _, err := lifecycleSkillsSetup(context.Background(), ws, skillsStep()); err == nil {
		t.Fatal("skills_setup succeeded although one skill could not be fetched")
	}
	if wrapped, ok := ws.Get("git_cleanup"); ok {
		if cleanup, isFunc := wrapped.(func()); isFunc {
			cleanup()
		}
	}

	skx8AssertPathAbsent(t, filepath.Join(repoDir, ".claude"), "scaffolding of a failed step")
}

// --- (3) pipeline setup clears the retired Codex root ------------------------

func TestKindSkillsSetup_CodexClearsManagedEntriesUnderTheRetiredRoot(t *testing.T) {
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
			srv, _ := skillsServer(t)
			loop := newLoopForKindTest(t, srv.URL)
			repoDir := initGitRepo(t)
			oldRootDir := filepath.Join(repoDir, filepath.FromSlash(direction.oldRoot))
			unmarked := filepath.Join(oldRootDir, "my-own", "SKILL.md")
			skx8WriteFile(t, unmarked, "# Mine\n")

			// A card under the old setting whose cleanup never ran (the runner
			// was killed mid-card): its skills are still on disk, marker and all.
			loop.provider = skx8CodexWithSkillsRoot(t, direction.oldRoot)
			skx8RunSkillsSetup(t, loop, repoDir, "house-style", "left-behind")
			skx8AssertManaged(t, repoDir, direction.oldRoot, "house-style", "left-behind")

			loop.provider = skx8CodexWithSkillsRoot(t, direction.newRoot)
			cleanup := skx8RunSkillsSetup(t, loop, repoDir, "house-style")

			skx8AssertSkillPresent(t, repoDir, direction.newRoot, "house-style")
			// Never both: Codex would list house-style twice.
			skx8AssertSkillAbsent(t, repoDir, direction.oldRoot, "house-style")
			skx8AssertSkillAbsent(t, repoDir, direction.oldRoot, "left-behind")
			skx8AssertManaged(t, repoDir, direction.oldRoot)
			skx8AssertFileContent(t, unmarked, "# Mine\n", "unmarked directory under the retired root")
			if status := gitStatusPorcelain(t, repoDir); status != "" {
				t.Errorf("git status = %q, want both Codex roots invisible to git", status)
			}

			cleanup()
			skx8AssertSkillAbsent(t, repoDir, direction.newRoot, "house-style")
			skx8AssertFileContent(t, unmarked, "# Mine\n", "unmarked directory under the retired root, after cleanup")
		})
	}
}

func TestKindSkillsSetup_ClaudeLeavesCodexRootsAlone(t *testing.T) {
	// Pin. Only a provider whose root is a setting has a retired root.
	srv, _ := skillsServer(t)
	loop := newLoopForKindTest(t, srv.URL)
	repoDir := initGitRepo(t)

	loop.provider = llm.NewCodexCLI()
	skx8RunSkillsSetup(t, loop, repoDir, "house-style")
	codexTreeBefore := skx8TreeSnapshot(t, filepath.Join(repoDir, ".codex"))

	loop.provider = llm.NewClaudeCLI()
	skx8RunSkillsSetup(t, loop, repoDir, "house-style")

	skx8AssertManaged(t, repoDir, skx8CodexDefaultRoot, "house-style")
	if got := skx8TreeSnapshot(t, filepath.Join(repoDir, ".codex")); fmt.Sprint(got) != fmt.Sprint(codexTreeBefore) {
		t.Errorf("a Claude card changed Codex's skills tree:\n got %v\nwant %v", got, codexTreeBefore)
	}
}

// --- (4) marker durability ---------------------------------------------------

func skx8ManySlugs(count int) []string {
	slugs := make([]string, 0, count)
	for i := 0; i < count; i++ {
		slugs = append(slugs, fmt.Sprintf("skill-%03d", i))
	}
	return slugs
}

func TestLoopSkills_MarkerListsEverySkillOfALargePass(t *testing.T) {
	// Pin. The marker is rewritten once per skill; none may be lost on the way.
	f := newSkx8LoopFixture(t, llm.NewClaudeCLI())
	slugs := skx8ManySlugs(40)

	f.iterate(t, slugs...)

	skx8AssertManaged(t, f.workDir, skx8ClaudeRoot, slugs...)
	for _, slug := range slugs {
		skx8AssertSkillPresent(t, f.workDir, skx8ClaudeRoot, slug)
	}
}

func TestLoopSkills_SkillsRootHoldsOnlySkillDirsAndTheMarker(t *testing.T) {
	// Pin. No staging or temp file may outlive a marker write: Codex and
	// Claude both scan this directory.
	f := newSkx8LoopFixture(t, llm.NewClaudeCLI())
	slugs := skx8ManySlugs(12)

	f.iterate(t, slugs...)
	f.iterate(t, slugs[:5]...)
	f.iterate(t, slugs...)

	entries, err := os.ReadDir(filepath.Join(f.workDir, ".claude", "skills"))
	if err != nil {
		t.Fatal(err)
	}
	expected := map[string]bool{skx8MarkerFileName: true}
	for _, slug := range slugs {
		expected[slug] = true
	}
	for _, entry := range entries {
		if !expected[entry.Name()] {
			t.Errorf("stray entry %q in the skills root, want only skill dirs and %s", entry.Name(), skx8MarkerFileName)
		}
	}
}

func TestLoopSkills_MarkerIsReplacedNotRewrittenInPlace(t *testing.T) {
	// An in-place rewrite truncates the marker first: a runner killed between
	// truncate and write leaves an empty marker, and an empty marker vouches
	// for nothing — every managed skill is orphaned on disk for good. Atomic
	// replacement (write a sibling, rename over) never exposes that state, and
	// it is observable without fault injection: the marker becomes a different
	// file, so a hard link taken before the rewrite keeps the old content.
	f := newSkx8LoopFixture(t, llm.NewClaudeCLI())
	f.iterate(t, "alpha")
	markerPath := skx8MarkerPath(f.workDir, skx8ClaudeRoot)
	heldLink := filepath.Join(t.TempDir(), "marker-before-rewrite")
	if err := os.Link(markerPath, heldLink); err != nil {
		t.Skipf("hard links unavailable: %v", err)
	}
	contentBefore, err := os.ReadFile(heldLink)
	if err != nil {
		t.Fatal(err)
	}

	f.iterate(t, "alpha", "beta")
	skx8AssertManaged(t, f.workDir, skx8ClaudeRoot, "alpha", "beta")

	contentAfter, err := os.ReadFile(heldLink)
	if err != nil {
		t.Fatal(err)
	}
	if string(contentAfter) != string(contentBefore) {
		t.Errorf("the marker was rewritten in place (the pre-rewrite link now reads %q) — a crash mid-write would leave a truncated marker", contentAfter)
	}
}

func TestLoopSkills_ConcurrentReaderNeverSeesAPartialMarker(t *testing.T) {
	// The same property from the reader's side: while passes rewrite the
	// marker, anything that reads it sees a complete document every time.
	f := newSkx8LoopFixture(t, llm.NewClaudeCLI())
	slugs := skx8ManySlugs(40)
	f.iterate(t, slugs...)
	markerPath := skx8MarkerPath(f.workDir, skx8ClaudeRoot)

	var stop atomic.Bool
	var partialReads atomic.Int64
	var firstPartial atomic.Value
	var readers sync.WaitGroup
	for reader := 0; reader < 4; reader++ {
		readers.Add(1)
		go func() {
			defer readers.Done()
			for !stop.Load() {
				raw, err := os.ReadFile(markerPath)
				if err != nil {
					continue // between passes the marker may legitimately be absent
				}
				var marker skx8Marker
				if json.Unmarshal(raw, &marker) != nil {
					if partialReads.Add(1) == 1 {
						firstPartial.Store(fmt.Sprintf("%d bytes: %.60q", len(raw), raw))
					}
				}
			}
		}()
	}

	for pass := 0; pass < 25 && partialReads.Load() == 0; pass++ {
		f.iterate(t, slugs[:20]...)
		f.iterate(t, slugs...)
	}
	stop.Store(true)
	readers.Wait()

	if n := partialReads.Load(); n != 0 {
		t.Errorf("a concurrent reader saw a partially written marker %d times (first: %v)", n, firstPartial.Load())
	}
}

// --- (5) symlinked skills root ------------------------------------------------

// skx8ManagedTreeElsewhere builds, outside the working dir, a skills root that
// carries a marker vouching for its skill directories — what a reconcile would
// happily delete if it followed a symlink there.
func skx8ManagedTreeElsewhere(t *testing.T, slugs ...string) (skillsRoot string) {
	t.Helper()
	skillsRoot = filepath.Join(t.TempDir(), "elsewhere", "skills")
	entries := make([]skx8MarkerEntry, 0, len(slugs))
	for _, slug := range slugs {
		skx8WriteFile(t, filepath.Join(skillsRoot, slug, "SKILL.md"), "lives outside the working dir\n")
		entries = append(entries, skx8MarkerEntry{Slug: slug, Version: 1, ContentHash: "hash-loop"})
	}
	marker, err := json.Marshal(skx8Marker{Skills: entries})
	if err != nil {
		t.Fatal(err)
	}
	skx8WriteFile(t, filepath.Join(skillsRoot, skx8MarkerFileName), string(marker))
	return skillsRoot
}

func skx8Symlink(t *testing.T, target, link string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(link), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(target, link); err != nil {
		t.Skipf("symlinks unavailable: %v", err)
	}
}

func skx8AssertElsewhereIntact(t *testing.T, skillsRoot string, slugs ...string) {
	t.Helper()
	for _, slug := range slugs {
		skx8AssertFileContent(t, filepath.Join(skillsRoot, slug, "SKILL.md"),
			"lives outside the working dir\n", "skill reached only through a symlink")
	}
}

func TestLoopSkills_ReconcileRemovesNothingThroughASymlinkedRoot(t *testing.T) {
	// The working dir is writable by the agent session. A symlink planted at
	// the skills root (or its parent) must not redirect the runner's deletes
	// to wherever it points, marker or no marker.
	layouts := map[string]func(t *testing.T, workDir, elsewhereRoot string){
		"skills root is a symlink": func(t *testing.T, workDir, elsewhereRoot string) {
			skx8Symlink(t, elsewhereRoot, filepath.Join(workDir, ".claude", "skills"))
		},
		"parent of the skills root is a symlink": func(t *testing.T, workDir, elsewhereRoot string) {
			skx8Symlink(t, filepath.Dir(elsewhereRoot), filepath.Join(workDir, ".claude"))
		},
	}
	for name, plantSymlink := range layouts {
		for _, boundSlugs := range [][]string{nil, {"alpha"}} {
			t.Run(fmt.Sprintf("%s, effective set %v", name, boundSlugs), func(t *testing.T) {
				f := newSkx8LoopFixture(t, llm.NewClaudeCLI())
				elsewhereRoot := skx8ManagedTreeElsewhere(t, "beta", "gamma")
				plantSymlink(t, f.workDir, elsewhereRoot)

				f.iterate(t, boundSlugs...)
				f.iterate(t, boundSlugs...)

				skx8AssertElsewhereIntact(t, elsewhereRoot, "beta", "gamma")
			})
		}
	}
}

func TestLoopSkills_ReconcileRemovesNothingThroughASymlinkedRetiredCodexRoot(t *testing.T) {
	layouts := map[string]func(t *testing.T, workDir, elsewhereRoot string){
		"retired root is a symlink": func(t *testing.T, workDir, elsewhereRoot string) {
			skx8Symlink(t, elsewhereRoot, filepath.Join(workDir, ".agents", "skills"))
		},
		"parent of the retired root is a symlink": func(t *testing.T, workDir, elsewhereRoot string) {
			skx8Symlink(t, filepath.Dir(elsewhereRoot), filepath.Join(workDir, ".agents"))
		},
	}
	for name, plantSymlink := range layouts {
		t.Run(name, func(t *testing.T) {
			// Default Codex root in use, so .agents/skills is the retired one.
			f := newSkx8LoopFixture(t, llm.NewCodexCLI())
			elsewhereRoot := skx8ManagedTreeElsewhere(t, "beta", "gamma")
			plantSymlink(t, f.workDir, elsewhereRoot)

			f.iterate(t, "alpha")
			f.iterate(t)

			skx8AssertElsewhereIntact(t, elsewhereRoot, "beta", "gamma")
		})
	}
}

func TestKindSkillsSetup_RemovesNothingThroughASymlinkedRetiredCodexRoot(t *testing.T) {
	layouts := map[string]func(t *testing.T, repoDir, elsewhereRoot string){
		"retired root is a symlink": func(t *testing.T, repoDir, elsewhereRoot string) {
			skx8Symlink(t, elsewhereRoot, filepath.Join(repoDir, ".codex", "skills"))
		},
		"parent of the retired root is a symlink": func(t *testing.T, repoDir, elsewhereRoot string) {
			skx8Symlink(t, filepath.Dir(elsewhereRoot), filepath.Join(repoDir, ".codex"))
		},
	}
	for name, plantSymlink := range layouts {
		t.Run(name, func(t *testing.T) {
			srv, _ := skillsServer(t)
			loop := newLoopForKindTest(t, srv.URL)
			loop.provider = skx8CodexWithSkillsRoot(t, skx8CodexAgentsRoot)
			repoDir := initGitRepo(t)
			elsewhereRoot := skx8ManagedTreeElsewhere(t, "beta", "gamma")
			plantSymlink(t, repoDir, elsewhereRoot)

			cleanup := skx8RunSkillsSetup(t, loop, repoDir, "house-style")
			cleanup()

			skx8AssertElsewhereIntact(t, elsewhereRoot, "beta", "gamma")
		})
	}
}
