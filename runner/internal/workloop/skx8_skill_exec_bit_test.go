// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package workloop

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/Valaris-Studio/backplane/runner/internal/llm"
	"github.com/Valaris-Studio/backplane/runner/internal/valaris"
)

// SKX-8: a published file may carry `"executable": true`. The runner writes
// those 0755 in the worktree and every other file 0644 — no shebang guessing
// (upstream modes are sloppy: 317 shebang files ship 100644) and no other mode
// bits. The backend's content_hash covers the bit, so two versions differing
// only in the bit never share a cache key; the runner compares hashes and keys
// its cache on them but never recomputes one.

// skx8ServedVersion decodes a version payload exactly as it arrives on the
// wire, so these tests pin the JSON field name rather than a Go field name.
func skx8ServedVersion(t *testing.T, payload string) *valaris.SkillVersionFiles {
	t.Helper()
	var version valaris.SkillVersionFiles
	if err := json.Unmarshal([]byte(payload), &version); err != nil {
		t.Fatalf("decoding served skill version: %v", err)
	}
	return &version
}

func skx8SkipWithoutExecBits(t *testing.T) {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("Windows has no POSIX executable bit")
	}
}

func skx8AssertMode(t *testing.T, path string, want os.FileMode) {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Errorf("stat %s: %v", path, err)
		return
	}
	if got := info.Mode().Perm(); got != want {
		t.Errorf("%s mode = %04o, want %04o", path, got, want)
	}
}

const skx8ScriptedSkillPayload = `{
  "version": 4,
  "content_hash": "hash-scripted",
  "files": [
    {"path": "SKILL.md", "content": "# Scripted\n"},
    {"path": "scripts/capture.sh", "content": "#!/bin/sh\necho capture\n", "executable": true},
    {"path": "scripts/helper.py", "content": "#!/usr/bin/env python3\nprint('helper')\n", "executable": false},
    {"path": "scripts/shebang-only.sh", "content": "#!/bin/sh\necho not flagged\n"},
    {"path": "bin/tool", "content": "binary-ish text\n", "executable": true}
  ]
}`

func skx8ScriptedManifest() []valaris.AssignmentSkill {
	return []valaris.AssignmentSkill{{Slug: "scripted", Version: 4, ContentHash: "hash-scripted"}}
}

func skx8AssertScriptedModes(t *testing.T, skillDir string) {
	t.Helper()
	skx8AssertMode(t, filepath.Join(skillDir, "scripts", "capture.sh"), 0o755)
	skx8AssertMode(t, filepath.Join(skillDir, "bin", "tool"), 0o755)
	skx8AssertMode(t, filepath.Join(skillDir, "SKILL.md"), 0o644)
	skx8AssertMode(t, filepath.Join(skillDir, "scripts", "helper.py"), 0o644)
	skx8AssertMode(t, filepath.Join(skillDir, "scripts", "shebang-only.sh"), 0o644)
}

func TestSkillExecBit_FreshMaterializationWritesFlaggedFiles0755(t *testing.T) {
	skx8SkipWithoutExecBits(t)
	fetcher := &fakeSkillFetcher{files: map[string]*valaris.SkillVersionFiles{
		"scripted": skx8ServedVersion(t, skx8ScriptedSkillPayload),
	}}
	m := newTestMaterializer(t, fetcher)
	destRoot := t.TempDir()

	if _, err := m.Materialize(context.Background(), "default", skx8ScriptedManifest(), destRoot, ".claude/skills"); err != nil {
		t.Fatalf("Materialize: %v", err)
	}

	skillDir := filepath.Join(destRoot, ".claude", "skills", "scripted")
	skx8AssertScriptedModes(t, skillDir)
	got, err := os.ReadFile(filepath.Join(skillDir, "scripts", "capture.sh"))
	if err != nil {
		t.Fatalf("reading the executable script: %v", err)
	}
	if string(got) != "#!/bin/sh\necho capture\n" {
		t.Errorf("executable script = %q, want the verbatim published content", got)
	}
}

func TestSkillExecBit_AbsentFieldMeansEveryFileIs0644(t *testing.T) {
	// A new runner against a backend that predates the field: nothing is
	// executable, and a shebang alone never earns the bit.
	skx8SkipWithoutExecBits(t)
	fetcher := &fakeSkillFetcher{files: map[string]*valaris.SkillVersionFiles{
		"plain": skx8ServedVersion(t, `{
		  "version": 1, "content_hash": "hash-plain",
		  "files": [
		    {"path": "SKILL.md", "content": "# Plain\n"},
		    {"path": "scripts/run.sh", "content": "#!/bin/bash\necho run\n"}
		  ]}`),
	}}
	m := newTestMaterializer(t, fetcher)
	destRoot := t.TempDir()
	manifest := []valaris.AssignmentSkill{{Slug: "plain", Version: 1, ContentHash: "hash-plain"}}

	if _, err := m.Materialize(context.Background(), "default", manifest, destRoot, ".claude/skills"); err != nil {
		t.Fatalf("Materialize: %v", err)
	}

	skillDir := filepath.Join(destRoot, ".claude", "skills", "plain")
	skx8AssertMode(t, filepath.Join(skillDir, "SKILL.md"), 0o644)
	skx8AssertMode(t, filepath.Join(skillDir, "scripts", "run.sh"), 0o644)
}

func TestSkillExecBit_AppliedWhenBundleComesFromCache(t *testing.T) {
	skx8SkipWithoutExecBits(t)
	fetcher := &fakeSkillFetcher{files: map[string]*valaris.SkillVersionFiles{
		"scripted": skx8ServedVersion(t, skx8ScriptedSkillPayload),
	}}
	m := newTestMaterializer(t, fetcher)
	firstWorktree, secondWorktree := t.TempDir(), t.TempDir()

	for _, destRoot := range []string{firstWorktree, secondWorktree} {
		if _, err := m.Materialize(context.Background(), "default", skx8ScriptedManifest(), destRoot, ".codex/skills"); err != nil {
			t.Fatalf("Materialize into %s: %v", destRoot, err)
		}
	}

	if n := fetcher.fetchCount("scripted"); n != 1 {
		t.Fatalf("fetch count = %d, want 1 — the second worktree must be served from the cache for this test to mean anything", n)
	}
	skx8AssertScriptedModes(t, filepath.Join(secondWorktree, ".codex", "skills", "scripted"))
}

func TestSkillExecBit_RematerializingTheSameWorktreeKeepsModes(t *testing.T) {
	// Loop mode re-materializes into the same directory every iteration.
	skx8SkipWithoutExecBits(t)
	fetcher := &fakeSkillFetcher{files: map[string]*valaris.SkillVersionFiles{
		"scripted": skx8ServedVersion(t, skx8ScriptedSkillPayload),
	}}
	m := newTestMaterializer(t, fetcher)
	destRoot := t.TempDir()

	for pass := 1; pass <= 3; pass++ {
		if _, err := m.Materialize(context.Background(), "default", skx8ScriptedManifest(), destRoot, ".claude/skills"); err != nil {
			t.Fatalf("Materialize pass %d: %v", pass, err)
		}
		skx8AssertScriptedModes(t, filepath.Join(destRoot, ".claude", "skills", "scripted"))
	}
}

func TestSkillExecBit_CacheEntryFromOlderRunnerIsNeverRead(t *testing.T) {
	// A runner that predates the bit cached every file 0644 at
	// <cacheDir>/<hash>/<slug>. The served hash now covers the bit, so that
	// layout can hold a mode-less copy under a hash a new backend also serves
	// with modes. The new runner keeps its bundles in its own cache namespace
	// and must not serve from the old one. The stale content is the tell: it
	// can only reach the worktree if the old entry was read.
	skx8SkipWithoutExecBits(t)
	fetcher := &fakeSkillFetcher{files: map[string]*valaris.SkillVersionFiles{
		"scripted": skx8ServedVersion(t, skx8ScriptedSkillPayload),
	}}
	m := newTestMaterializer(t, fetcher)

	olderRunnerEntry := filepath.Join(m.cacheDir, "hash-scripted", "scripted")
	for relPath, content := range map[string]string{
		"SKILL.md":                "STALE COPY FROM THE OLDER RUNNER\n",
		"scripts/capture.sh":      "#!/bin/sh\necho stale\n",
		"scripts/helper.py":       "stale\n",
		"scripts/shebang-only.sh": "stale\n",
		"bin/tool":                "stale\n",
		cacheCompleteMarker:       "hash-scripted",
	} {
		skx8WriteFile(t, filepath.Join(olderRunnerEntry, filepath.FromSlash(relPath)), content)
	}

	firstWorktree, secondWorktree := t.TempDir(), t.TempDir()
	for _, destRoot := range []string{firstWorktree, secondWorktree} {
		if _, err := m.Materialize(context.Background(), "default", skx8ScriptedManifest(), destRoot, ".claude/skills"); err != nil {
			t.Fatalf("Materialize into %s: %v", destRoot, err)
		}
		skillDir := filepath.Join(destRoot, ".claude", "skills", "scripted")
		skx8AssertScriptedModes(t, skillDir)
		skx8AssertFileContent(t, filepath.Join(skillDir, "SKILL.md"), "# Scripted\n", "served content, not the older runner's cache entry")
		skx8AssertFileContent(t, filepath.Join(skillDir, "scripts", "capture.sh"), "#!/bin/sh\necho capture\n", "served script, not the older runner's cache entry")
	}

	// Ignoring the old entry costs exactly one fetch; the new namespace then
	// serves the second worktree with correct modes and no re-fetch.
	if n := fetcher.fetchCount("scripted"); n != 1 {
		t.Errorf("fetch count = %d, want 1 (old entry ignored once, new cache entry reused after)", n)
	}
}

func TestSkillExecBit_FlagDoesNotDisturbContentHashCheck(t *testing.T) {
	// The runner only compares manifest hash against served hash. A flagged
	// bundle must pass that comparison untouched, and a wrong hash must still
	// be refused before anything executable reaches the worktree.
	skx8SkipWithoutExecBits(t)
	fetcher := &fakeSkillFetcher{files: map[string]*valaris.SkillVersionFiles{
		"scripted": skx8ServedVersion(t, skx8ScriptedSkillPayload),
	}}
	m := newTestMaterializer(t, fetcher)

	matching := t.TempDir()
	if _, err := m.Materialize(context.Background(), "default", skx8ScriptedManifest(), matching, ".claude/skills"); err != nil {
		t.Fatalf("Materialize with a matching hash: %v", err)
	}
	skx8AssertMode(t, filepath.Join(matching, ".claude", "skills", "scripted", "scripts", "capture.sh"), 0o755)

	mismatching := t.TempDir()
	wrongHash := []valaris.AssignmentSkill{{Slug: "scripted", Version: 4, ContentHash: "hash-someone-else"}}
	_, err := m.Materialize(context.Background(), "default", wrongHash, mismatching, ".claude/skills")
	if err == nil || !strings.Contains(err.Error(), "content hash") {
		t.Errorf("Materialize with a mismatching hash: err = %v, want the content-hash refusal", err)
	}
	if _, statErr := os.Stat(filepath.Join(mismatching, ".claude")); statErr == nil {
		t.Error("a hash-mismatched bundle reached the worktree")
	}
}

// skx8ExecBitServer serves one version payload carrying the executable flag,
// so the field is exercised through the real client decode, not a Go literal.
func skx8ExecBitServer(t *testing.T, contentHash string) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if serveDefaultPlatformConfig(w, r) {
			return
		}
		if strings.Contains(r.URL.Path, "/skills/") && strings.Contains(r.URL.Path, "/versions/") {
			_ = json.NewEncoder(w).Encode(map[string]any{
				"version":      2,
				"content_hash": contentHash,
				"files": []map[string]any{
					{"path": "SKILL.md", "content": "# Memgraph\n"},
					{"path": "scripts/capture_sim_memgraph.sh", "content": "#!/bin/sh\necho leaks\n", "executable": true},
					{"path": "references/notes.md", "content": "notes\n", "executable": false},
				},
			})
			return
		}
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("{}"))
	}))
	t.Cleanup(srv.Close)
	return srv
}

func TestKindSkillsSetup_PipelineWorktreeGetsExecutableScripts(t *testing.T) {
	skx8SkipWithoutExecBits(t)
	// A hash no other test uses: lifecycleSkillsSetup shares the package-wide
	// cache, and a hit from another test would skip the fetch under test.
	const contentHash = "hash-skx8-exec-pipeline"
	srv := skx8ExecBitServer(t, contentHash)
	loop := newLoopForKindTest(t, srv.URL)
	loop.provider = llm.NewClaudeCLI()
	repoDir := initGitRepo(t)

	manifest := []valaris.AssignmentSkill{{Slug: "ios-memgraph-leaks", Version: 2, ContentHash: contentHash}}
	ws := skillsWalkState(t, loop, repoDir, manifest)
	if _, _, err := lifecycleSkillsSetup(context.Background(), ws, skillsStep()); err != nil {
		t.Fatalf("skills_setup: %v", err)
	}

	skillDir := filepath.Join(repoDir, ".claude", "skills", "ios-memgraph-leaks")
	skx8AssertMode(t, filepath.Join(skillDir, "scripts", "capture_sim_memgraph.sh"), 0o755)
	skx8AssertMode(t, filepath.Join(skillDir, "SKILL.md"), 0o644)
	skx8AssertMode(t, filepath.Join(skillDir, "references", "notes.md"), 0o644)
}
