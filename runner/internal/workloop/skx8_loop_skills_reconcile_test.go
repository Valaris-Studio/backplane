// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package workloop

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"testing"

	"github.com/Valaris-Studio/backplane/runner/internal/llm"
)

// SKX-8: loop mode's missing off switch. A skill unbound or disabled on the
// board must be gone from disk on the next iteration, and the runner may only
// ever delete directories it materialized itself. Ownership is recorded in one
// marker per skills root, outside the skill folders so their bytes stay
// identical to what was published.
//
// Marker contract these tests pin (coordinator ruling 1):
//
//	<skills root>/.backplane-skills.json
//	{"skills":[{"slug":"alpha","version":1,"content_hash":"hash-loop"}]}
//
// Extra keys are allowed; the three per-skill keys and the top-level "skills"
// array are what the reconciler reads back.
const skx8MarkerFileName = ".backplane-skills.json"

type skx8MarkerEntry struct {
	Slug        string `json:"slug"`
	Version     int    `json:"version"`
	ContentHash string `json:"content_hash"`
}

type skx8Marker struct {
	Skills []skx8MarkerEntry `json:"skills"`
}

type skx8BoundSkill struct {
	slug    string
	version int
}

// skx8SetBoardSkills scripts the board's effective set. Every skill carries
// content hash "hash-loop" because that is the only hash loopModeServer's
// version route serves — any other value would trip the mismatch refusal.
func skx8SetBoardSkills(t *testing.T, srv *loopModeServer, skills ...skx8BoundSkill) {
	t.Helper()
	rows := make([]map[string]any, 0, len(skills))
	for _, skill := range skills {
		rows = append(rows, map[string]any{
			"slug": skill.slug, "name": skill.slug,
			"version": skill.version, "content_hash": "hash-loop",
		})
	}
	body, err := json.Marshal(map[string]any{"skills": rows})
	if err != nil {
		t.Fatalf("marshal board skills: %v", err)
	}
	srv.mu.Lock()
	srv.boardSkillsBody = string(body)
	srv.mu.Unlock()
}

func skx8Bound(slugs ...string) []skx8BoundSkill {
	bound := make([]skx8BoundSkill, 0, len(slugs))
	for _, slug := range slugs {
		bound = append(bound, skx8BoundSkill{slug: slug, version: 1})
	}
	return bound
}

type skx8LoopFixture struct {
	mode     *LoopMode
	srv      *loopModeServer
	provider llm.Provider
	workDir  string
}

func newSkx8LoopFixture(t *testing.T, provider llm.Provider) *skx8LoopFixture {
	t.Helper()
	srv := newLoopModeServer(t, loopConfigJSON(t, baseLoopConfig()))
	return &skx8LoopFixture{
		mode:     newLoopModeForServer(t, srv, provider),
		srv:      srv,
		provider: provider,
		workDir:  t.TempDir(),
	}
}

// iterate models one loop iteration's skills pass against the given effective
// set, through the same method Run calls before every Execute.
func (f *skx8LoopFixture) iterate(t *testing.T, slugs ...string) {
	t.Helper()
	f.iterateVersions(t, skx8Bound(slugs...)...)
}

func (f *skx8LoopFixture) iterateVersions(t *testing.T, skills ...skx8BoundSkill) {
	t.Helper()
	skx8SetBoardSkills(t, f.srv, skills...)
	f.mode.materializeBoardSkills(context.Background(), f.provider, f.workDir)
}

func skx8MarkerPath(workDir, skillsRelDir string) string {
	return filepath.Join(workDir, filepath.FromSlash(skillsRelDir), skx8MarkerFileName)
}

func skx8ReadMarker(t *testing.T, workDir, skillsRelDir string) skx8Marker {
	t.Helper()
	raw, err := os.ReadFile(skx8MarkerPath(workDir, skillsRelDir))
	if err != nil {
		t.Fatalf("reading skills marker under %s: %v", skillsRelDir, err)
	}
	var marker skx8Marker
	if err := json.Unmarshal(raw, &marker); err != nil {
		t.Fatalf("skills marker under %s is not valid JSON: %v\n%s", skillsRelDir, err, raw)
	}
	return marker
}

// skx8ManagedSlugs treats an absent marker as "nothing managed": whether the
// runner deletes an emptied marker or rewrites it with no entries is its call.
func skx8ManagedSlugs(t *testing.T, workDir, skillsRelDir string) []string {
	t.Helper()
	if _, err := os.Stat(skx8MarkerPath(workDir, skillsRelDir)); os.IsNotExist(err) {
		return []string{}
	}
	slugs := []string{}
	for _, entry := range skx8ReadMarker(t, workDir, skillsRelDir).Skills {
		slugs = append(slugs, entry.Slug)
	}
	sort.Strings(slugs)
	return slugs
}

func skx8AssertManaged(t *testing.T, workDir, skillsRelDir string, want ...string) {
	t.Helper()
	if want == nil {
		want = []string{}
	}
	sort.Strings(want)
	if got := skx8ManagedSlugs(t, workDir, skillsRelDir); !reflect.DeepEqual(got, want) {
		t.Errorf("marker under %s lists %v, want %v", skillsRelDir, got, want)
	}
}

func skx8WriteFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func skx8AssertFileContent(t *testing.T, path, want, why string) {
	t.Helper()
	got, err := os.ReadFile(path)
	if err != nil {
		t.Errorf("%s: %s is gone: %v", why, path, err)
		return
	}
	if string(got) != want {
		t.Errorf("%s: %s = %q, want it byte-identical at %q", why, path, got, want)
	}
}

func skx8AssertSkillPresent(t *testing.T, workDir, skillsRelDir, slug string) {
	t.Helper()
	skillMD := filepath.Join(workDir, filepath.FromSlash(skillsRelDir), slug, "SKILL.md")
	if _, err := os.Stat(skillMD); err != nil {
		t.Errorf("skill %q is not materialized under %s: %v", slug, skillsRelDir, err)
	}
}

func skx8AssertSkillAbsent(t *testing.T, workDir, skillsRelDir, slug string) {
	t.Helper()
	dir := filepath.Join(workDir, filepath.FromSlash(skillsRelDir), slug)
	if _, err := os.Lstat(dir); !os.IsNotExist(err) {
		t.Errorf("skill dir %s/%s is still on disk (err=%v), want it removed", skillsRelDir, slug, err)
	}
}

// skx8TreeSnapshot maps every path under root to its content (directories map
// to "<dir>"), so two passes can be compared for an exact no-op.
func skx8TreeSnapshot(t *testing.T, root string) map[string]string {
	t.Helper()
	snapshot := map[string]string{}
	err := filepath.WalkDir(root, func(path string, entry os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		if entry.IsDir() {
			snapshot[rel] = "<dir>"
			return nil
		}
		if entry.Name() == skx8MarkerFileName {
			return nil // compared semantically; its formatting is the runner's call
		}
		content, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		snapshot[rel] = string(content)
		return nil
	})
	if err != nil {
		t.Fatalf("walking %s: %v", root, err)
	}
	return snapshot
}

const skx8ClaudeRoot = ".claude/skills"

func TestLoopSkills_WritesMarkerListingMaterializedSkills(t *testing.T) {
	f := newSkx8LoopFixture(t, llm.NewClaudeCLI())

	f.iterate(t, "alpha", "beta")

	marker := skx8ReadMarker(t, f.workDir, skx8ClaudeRoot)
	if len(marker.Skills) != 2 {
		t.Fatalf("marker lists %d skills, want the 2 this runner materialized: %+v", len(marker.Skills), marker.Skills)
	}
	bySlug := map[string]skx8MarkerEntry{}
	for _, entry := range marker.Skills {
		bySlug[entry.Slug] = entry
	}
	for _, slug := range []string{"alpha", "beta"} {
		entry, listed := bySlug[slug]
		if !listed {
			t.Errorf("marker does not list %q: %+v", slug, marker.Skills)
			continue
		}
		if entry.Version != 1 {
			t.Errorf("marker %q version = %d, want 1", slug, entry.Version)
		}
		if entry.ContentHash != "hash-loop" {
			t.Errorf("marker %q content_hash = %q, want hash-loop", slug, entry.ContentHash)
		}
	}
}

func TestLoopSkills_MarkerSitsOutsideSkillFolders(t *testing.T) {
	// A sidecar inside a skill folder would change the bytes of the published
	// bundle the agent reads.
	f := newSkx8LoopFixture(t, llm.NewClaudeCLI())

	f.iterate(t, "alpha")

	if _, err := os.Stat(skx8MarkerPath(f.workDir, skx8ClaudeRoot)); err != nil {
		t.Fatalf("no marker at the skills root: %v", err)
	}
	entries, err := os.ReadDir(filepath.Join(f.workDir, ".claude", "skills", "alpha"))
	if err != nil {
		t.Fatalf("reading materialized skill dir: %v", err)
	}
	if len(entries) != 1 || entries[0].Name() != "SKILL.md" {
		names := []string{}
		for _, entry := range entries {
			names = append(names, entry.Name())
		}
		t.Errorf("skill folder holds %v, want exactly the published [SKILL.md]", names)
	}
}

func TestLoopSkills_MarkerFollowsVersionChange(t *testing.T) {
	f := newSkx8LoopFixture(t, llm.NewClaudeCLI())

	f.iterateVersions(t, skx8BoundSkill{slug: "alpha", version: 1})
	f.iterateVersions(t, skx8BoundSkill{slug: "alpha", version: 2})

	marker := skx8ReadMarker(t, f.workDir, skx8ClaudeRoot)
	if len(marker.Skills) != 1 {
		t.Fatalf("marker lists %+v, want a single alpha entry", marker.Skills)
	}
	if marker.Skills[0].Slug != "alpha" || marker.Skills[0].Version != 2 {
		t.Errorf("marker entry = %+v, want alpha at version 2", marker.Skills[0])
	}
}

func TestLoopSkills_RemovesUnboundSkillOnNextIteration(t *testing.T) {
	f := newSkx8LoopFixture(t, llm.NewClaudeCLI())

	f.iterate(t, "alpha", "beta")
	skx8AssertSkillPresent(t, f.workDir, skx8ClaudeRoot, "beta")

	f.iterate(t, "alpha")

	skx8AssertSkillAbsent(t, f.workDir, skx8ClaudeRoot, "beta")
	skx8AssertSkillPresent(t, f.workDir, skx8ClaudeRoot, "alpha")
	skx8AssertManaged(t, f.workDir, skx8ClaudeRoot, "alpha")
}

func TestLoopSkills_RemovesEveryManagedSkillWhenSetBecomesEmpty(t *testing.T) {
	// Disabling a board's last skill empties the effective set. That is the
	// case the old "empty set => return early" shortcut silently skipped.
	f := newSkx8LoopFixture(t, llm.NewClaudeCLI())

	f.iterate(t, "alpha", "beta")
	f.iterate(t)

	skx8AssertSkillAbsent(t, f.workDir, skx8ClaudeRoot, "alpha")
	skx8AssertSkillAbsent(t, f.workDir, skx8ClaudeRoot, "beta")
	skx8AssertManaged(t, f.workDir, skx8ClaudeRoot)
}

func TestLoopSkills_ReboundSkillComesBack(t *testing.T) {
	f := newSkx8LoopFixture(t, llm.NewClaudeCLI())

	f.iterate(t, "alpha")
	f.iterate(t)
	f.iterate(t, "alpha")

	skx8AssertSkillPresent(t, f.workDir, skx8ClaudeRoot, "alpha")
	skx8AssertManaged(t, f.workDir, skx8ClaudeRoot, "alpha")
}

// skx8UnbindingProvider unbinds a skill from inside the first session, the way
// a board edit lands mid-run, and records what the second session saw on disk.
type skx8UnbindingProvider struct {
	*llm.MockProvider
	executions int
	onExecute  func(execution int, workDir string)
}

func (p *skx8UnbindingProvider) SkillsRelDir() string { return skx8ClaudeRoot }

func (p *skx8UnbindingProvider) Execute(ctx context.Context, prompt string, opts llm.Options) (*llm.Result, error) {
	p.executions++
	p.onExecute(p.executions, opts.WorkingDir)
	return p.MockProvider.Execute(ctx, prompt, opts)
}

func TestLoopMode_UnboundSkillIsGoneBeforeTheNextSession(t *testing.T) {
	cfg := baseLoopConfig()
	cfg.MaxIterations = 2
	srv := newLoopModeServer(t, loopConfigJSON(t, cfg))
	skx8SetBoardSkills(t, srv, skx8Bound("alpha", "beta")...)

	betaSeenBySession := map[int]bool{}
	alphaSeenBySession := map[int]bool{}
	provider := &skx8UnbindingProvider{MockProvider: llm.NewMockProvider("ok", "ok")}
	provider.onExecute = func(execution int, workDir string) {
		_, betaErr := os.Stat(filepath.Join(workDir, ".claude/skills/beta/SKILL.md"))
		_, alphaErr := os.Stat(filepath.Join(workDir, ".claude/skills/alpha/SKILL.md"))
		betaSeenBySession[execution] = betaErr == nil
		alphaSeenBySession[execution] = alphaErr == nil
		if execution == 1 {
			skx8SetBoardSkills(t, srv, skx8Bound("alpha")...)
		}
	}
	m := newLoopModeForServer(t, srv, provider)

	if err := m.Run(context.Background()); err != nil {
		t.Fatalf("Run: %v", err)
	}
	if provider.executions != 2 {
		t.Fatalf("provider ran %d sessions, want 2", provider.executions)
	}
	if !betaSeenBySession[1] || !alphaSeenBySession[1] {
		t.Fatalf("first session saw alpha=%v beta=%v, want both materialized",
			alphaSeenBySession[1], betaSeenBySession[1])
	}
	if betaSeenBySession[2] {
		t.Error("second session still had the unbound skill on disk — disabling is not an off switch")
	}
	if !alphaSeenBySession[2] {
		t.Error("second session lost a skill that is still bound")
	}
}

func TestLoopSkills_LeavesUnmanagedEntriesAlone(t *testing.T) {
	// The skills root is shared with whatever a person put there by hand. The
	// runner created none of it, so no reconcile may touch it — not even when
	// every managed skill is being removed.
	f := newSkx8LoopFixture(t, llm.NewClaudeCLI())
	root := filepath.Join(f.workDir, ".claude", "skills")
	userSkill := filepath.Join(root, "my-own", "SKILL.md")
	userScript := filepath.Join(root, "my-own", "scripts", "run.sh")
	looseFile := filepath.Join(root, "NOTES.md")
	siblingOfRoot := filepath.Join(f.workDir, ".claude", "settings.json")
	skx8WriteFile(t, userSkill, "# Mine\n")
	skx8WriteFile(t, userScript, "#!/bin/sh\necho mine\n")
	skx8WriteFile(t, looseFile, "hand-written notes\n")
	skx8WriteFile(t, siblingOfRoot, "{}\n")

	f.iterate(t, "alpha")
	skx8AssertManaged(t, f.workDir, skx8ClaudeRoot, "alpha")
	f.iterate(t)

	skx8AssertSkillAbsent(t, f.workDir, skx8ClaudeRoot, "alpha")
	skx8AssertFileContent(t, userSkill, "# Mine\n", "user-created skill")
	skx8AssertFileContent(t, userScript, "#!/bin/sh\necho mine\n", "user-created skill script")
	skx8AssertFileContent(t, looseFile, "hand-written notes\n", "loose file in the skills root")
	skx8AssertFileContent(t, siblingOfRoot, "{}\n", "file next to the skills root")
}

func TestLoopSkills_AdoptsOnlyDirectoriesItMaterializes(t *testing.T) {
	// Coordinator ruling 2. Both directories predate the marker (an older
	// runner wrote them). "legacy" is bound again, so this runner materializes
	// it and thereby owns it; "orphan" was already unbound before the upgrade
	// and nothing ever proves the runner wrote it, so it stays forever.
	f := newSkx8LoopFixture(t, llm.NewClaudeCLI())
	root := filepath.Join(f.workDir, ".claude", "skills")
	skx8WriteFile(t, filepath.Join(root, "legacy", "SKILL.md"), "old runner copy\n")
	orphan := filepath.Join(root, "orphan", "SKILL.md")
	skx8WriteFile(t, orphan, "unbound before the upgrade\n")

	f.iterate(t, "legacy")
	skx8AssertManaged(t, f.workDir, skx8ClaudeRoot, "legacy")
	skx8AssertFileContent(t, orphan, "unbound before the upgrade\n", "unadopted directory, first pass")

	f.iterate(t)

	skx8AssertSkillAbsent(t, f.workDir, skx8ClaudeRoot, "legacy")
	skx8AssertFileContent(t, orphan, "unbound before the upgrade\n", "unadopted directory, after everything was unbound")
}

func TestLoopSkills_MissingMarkerRemovesNothingAndIsRebuilt(t *testing.T) {
	f := newSkx8LoopFixture(t, llm.NewClaudeCLI())

	f.iterate(t, "alpha", "beta")
	if err := os.Remove(skx8MarkerPath(f.workDir, skx8ClaudeRoot)); err != nil {
		t.Fatalf("removing the marker to simulate its loss: %v", err)
	}

	f.iterate(t, "alpha")

	// Without the marker nothing proves beta is the runner's, so it survives.
	skx8AssertSkillPresent(t, f.workDir, skx8ClaudeRoot, "beta")
	skx8AssertSkillPresent(t, f.workDir, skx8ClaudeRoot, "alpha")
	skx8AssertManaged(t, f.workDir, skx8ClaudeRoot, "alpha")

	f.iterate(t)
	skx8AssertSkillAbsent(t, f.workDir, skx8ClaudeRoot, "alpha")
	skx8AssertSkillPresent(t, f.workDir, skx8ClaudeRoot, "beta")
}

func TestLoopSkills_UnreadableMarkerRemovesNothingAndIsRebuilt(t *testing.T) {
	unreadableMarkers := map[string]string{
		"truncated json":      `{"skills":[{"slug":"beta"`,
		"not json":            "these are not the skills you are looking for\n",
		"empty file":          "",
		"json null":           "null",
		"top-level array":     `[{"slug":"beta","version":1,"content_hash":"hash-loop"}]`,
		"skills is a string":  `{"skills":"beta"}`,
		"skills holds a bare": `{"skills":["beta"]}`,
	}
	for name, markerContent := range unreadableMarkers {
		t.Run(name, func(t *testing.T) {
			f := newSkx8LoopFixture(t, llm.NewClaudeCLI())
			userSkill := filepath.Join(f.workDir, ".claude", "skills", "my-own", "SKILL.md")
			skx8WriteFile(t, userSkill, "# Mine\n")

			f.iterate(t, "alpha", "beta")
			if err := os.WriteFile(skx8MarkerPath(f.workDir, skx8ClaudeRoot), []byte(markerContent), 0o644); err != nil {
				t.Fatal(err)
			}

			f.iterate(t, "alpha")

			// A marker that cannot be trusted proves ownership of nothing.
			skx8AssertSkillPresent(t, f.workDir, skx8ClaudeRoot, "beta")
			skx8AssertFileContent(t, userSkill, "# Mine\n", "user-created skill")
			// The pass still does its job and leaves a marker it can trust next time.
			skx8AssertSkillPresent(t, f.workDir, skx8ClaudeRoot, "alpha")
			skx8AssertManaged(t, f.workDir, skx8ClaudeRoot, "alpha")

			f.iterate(t)
			skx8AssertSkillAbsent(t, f.workDir, skx8ClaudeRoot, "alpha")
			skx8AssertFileContent(t, userSkill, "# Mine\n", "user-created skill after recovery")
		})
	}
}

func TestLoopSkills_MarkerPathsEscapingTheRootDeleteNothing(t *testing.T) {
	// The marker is a file on disk an agent session can rewrite. Whatever it
	// says, a reconcile may only ever delete a direct child of the skills root.
	outsideWorkDir := t.TempDir()
	outsideFile := filepath.Join(outsideWorkDir, "precious.txt")
	skx8WriteFile(t, outsideFile, "outside the working dir\n")
	symlinkTarget := t.TempDir()
	symlinkTargetFile := filepath.Join(symlinkTarget, "linked.txt")
	skx8WriteFile(t, symlinkTargetFile, "behind a symlink\n")

	hostileSlugs := []string{
		"../../victim",          // climbs to <workDir>/victim
		"..",                    // the root's parent, .claude
		".",                     // the skills root itself
		"",                      // joins to the skills root itself
		"../skills-backup",      // a sibling of the root
		"my-own/references",     // inside a folder the runner never created
		"alpha/../../../victim", // cleans to an escape
		outsideWorkDir,          // absolute path
		"./my-own",              // unclean spelling of an unmanaged folder
	}

	for _, boundSlugs := range [][]string{nil, {"alpha"}} {
		t.Run(fmt.Sprintf("effective set %v", boundSlugs), func(t *testing.T) {
			f := newSkx8LoopFixture(t, llm.NewClaudeCLI())
			root := filepath.Join(f.workDir, ".claude", "skills")

			victim := filepath.Join(f.workDir, "victim", "data.txt")
			settings := filepath.Join(f.workDir, ".claude", "settings.json")
			backup := filepath.Join(f.workDir, ".claude", "skills-backup", "SKILL.md")
			userSkill := filepath.Join(root, "my-own", "SKILL.md")
			userReference := filepath.Join(root, "my-own", "references", "guide.md")
			skx8WriteFile(t, victim, "loop working data\n")
			skx8WriteFile(t, settings, "{}\n")
			skx8WriteFile(t, backup, "# Backup\n")
			skx8WriteFile(t, userSkill, "# Mine\n")
			skx8WriteFile(t, userReference, "guide\n")
			if err := os.Symlink(symlinkTarget, filepath.Join(root, "linked")); err != nil {
				t.Skipf("symlinks unavailable: %v", err)
			}

			entries := []skx8MarkerEntry{{Slug: "linked", Version: 1, ContentHash: "hash-loop"}}
			for _, slug := range hostileSlugs {
				entries = append(entries, skx8MarkerEntry{Slug: slug, Version: 1, ContentHash: "hash-loop"})
			}
			hostileMarker, err := json.Marshal(skx8Marker{Skills: entries})
			if err != nil {
				t.Fatal(err)
			}
			skx8WriteFile(t, skx8MarkerPath(f.workDir, skx8ClaudeRoot), string(hostileMarker))

			f.iterate(t, boundSlugs...)

			skx8AssertFileContent(t, victim, "loop working data\n", "path above the skills root")
			skx8AssertFileContent(t, settings, "{}\n", "sibling of the skills root")
			skx8AssertFileContent(t, backup, "# Backup\n", "sibling directory of the skills root")
			skx8AssertFileContent(t, userSkill, "# Mine\n", "unmanaged skill folder")
			skx8AssertFileContent(t, userReference, "guide\n", "nested path inside an unmanaged folder")
			skx8AssertFileContent(t, outsideFile, "outside the working dir\n", "absolute path outside the working dir")
			skx8AssertFileContent(t, symlinkTargetFile, "behind a symlink\n", "target of a symlinked entry")
		})
	}
}

func TestLoopSkills_RepeatedIterationsAreIdempotent(t *testing.T) {
	f := newSkx8LoopFixture(t, llm.NewClaudeCLI())
	root := filepath.Join(f.workDir, ".claude", "skills")
	skx8WriteFile(t, filepath.Join(root, "my-own", "SKILL.md"), "# Mine\n")

	f.iterate(t, "alpha", "beta")
	afterFirstPass := skx8TreeSnapshot(t, f.workDir)
	skx8AssertManaged(t, f.workDir, skx8ClaudeRoot, "alpha", "beta")

	f.iterate(t, "alpha", "beta")
	f.iterate(t, "alpha", "beta")
	if got := skx8TreeSnapshot(t, f.workDir); !reflect.DeepEqual(got, afterFirstPass) {
		t.Errorf("an unchanged effective set changed the tree:\n got %v\nwant %v", got, afterFirstPass)
	}
	skx8AssertManaged(t, f.workDir, skx8ClaudeRoot, "alpha", "beta")

	f.iterate(t, "alpha")
	afterRemoval := skx8TreeSnapshot(t, f.workDir)
	skx8AssertSkillAbsent(t, f.workDir, skx8ClaudeRoot, "beta")

	f.iterate(t, "alpha")
	if got := skx8TreeSnapshot(t, f.workDir); !reflect.DeepEqual(got, afterRemoval) {
		t.Errorf("repeating a removal pass changed the tree:\n got %v\nwant %v", got, afterRemoval)
	}
	skx8AssertManaged(t, f.workDir, skx8ClaudeRoot, "alpha")
}

func TestLoopSkills_EmptySetOnFreshWorkDirCreatesNothing(t *testing.T) {
	// A board that never bound a skill must not grow a skills root or a marker.
	f := newSkx8LoopFixture(t, llm.NewClaudeCLI())

	f.iterate(t)
	f.iterate(t)

	leftovers, err := os.ReadDir(f.workDir)
	if err != nil {
		t.Fatal(err)
	}
	if len(leftovers) != 0 {
		names := []string{}
		for _, entry := range leftovers {
			names = append(names, entry.Name())
		}
		t.Errorf("empty effective set wrote %v into a fresh working dir, want nothing", names)
	}
}

func TestLoopSkills_FetchOutageRemovesNothing(t *testing.T) {
	// "Could not read the effective set" is not "the effective set is empty".
	// Treating an outage as an unbind would strip every skill off a healthy
	// board for one iteration.
	f := newSkx8LoopFixture(t, llm.NewClaudeCLI())
	f.iterate(t, "alpha", "beta")

	f.srv.mu.Lock()
	f.srv.boardSkillsBody = `{"skills": this is not json`
	f.srv.mu.Unlock()
	f.mode.materializeBoardSkills(context.Background(), f.provider, f.workDir)

	skx8AssertSkillPresent(t, f.workDir, skx8ClaudeRoot, "alpha")
	skx8AssertSkillPresent(t, f.workDir, skx8ClaudeRoot, "beta")
	skx8AssertManaged(t, f.workDir, skx8ClaudeRoot, "alpha", "beta")

	// Once the board answers again the pending unbind still lands.
	f.iterate(t, "alpha")
	skx8AssertSkillAbsent(t, f.workDir, skx8ClaudeRoot, "beta")
}
