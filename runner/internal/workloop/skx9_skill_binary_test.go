// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package workloop

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"sort"
	"strings"
	"sync"
	"testing"
	"unicode/utf8"

	"github.com/Valaris-Studio/backplane/runner/internal/llm"
	"github.com/Valaris-Studio/backplane/runner/internal/valaris"
)

// SKX-9: a published skill may carry binary files (fonts, images, compiled
// helpers). The runner reads the version with `binary=manifest`, where a
// binary entry has no `content`, only `binary: true`, its `sha256` and its
// `size`, and then downloads each binary from the raw file route. It writes
// the bytes verbatim and only after digest and length check out: a skill it
// cannot verify does not materialize at all, because a hollow font reported
// as success is worse than a failed card.
//
// Every test runs the real client against a served backend, so the tests pin
// the routes and the JSON field names and stay independent of Go field names.

// NUL plus sequences that are not UTF-8: the two properties that make the
// backend store a file as a blob, and the two a string round trip corrupts.
var (
	skx9GlyphBytes = []byte{0x00, 0xff, 0xfe, 'B', 'P', 0x00, 0xc3, 0x28, 0x80, 0x0a}
	skx9ToolBytes  = []byte{0x7f, 'E', 'L', 'F', 0x00, 0x80, 0xfe, 0x00, 0x00, 0xed, 0xa0, 0x80}
	skx9BoldBytes  = []byte{0x00, 0x01, 0x00, 0x00, 0xff, 'b', 'o', 'l', 'd', 0x00, 0xfe, 0x80, 0x0d, 0x0a}
	// Same length as the glyphs, different bytes: only the digest tells them apart.
	skx9ForgedGlyphBytes = []byte{0x00, 0xff, 0xfe, 'B', 'P', 0x00, 0xc3, 0x28, 0x80, 0x0b}
)

const (
	skx9NewerClientRefusal = `{"detail":"This skill version has binary files; update the Backplane runner.","error_code":"binary_files_need_newer_client"}`
	skx9InlineBytesRefusal = `{"detail":"test backend: the runner must ask for binary=manifest and fetch bytes from the raw file route","error_code":"inline_bytes_requested"}`
)

const (
	skx9GlyphsPath = "assets/glyphs.bin"
	skx9ToolPath   = "bin/subset-tool"
	skx9BoldPath   = "assets/weights/bold/glyphs.bin"
)

func skx9Digest(payload []byte) string {
	sum := sha256.Sum256(payload)
	return hex.EncodeToString(sum[:])
}

// skx9RawFile is what the raw file route answers for one path. A zero status
// answers 200 with body.
type skx9RawFile struct {
	status int
	body   []byte
}

// skx9ServedSkill is one skill version as the backend holds it: the manifest
// entries of its version route and the bytes of its raw file route. A
// non-zero status fails the version route with errorBody.
type skx9ServedSkill struct {
	version     int
	contentHash string
	entries     []map[string]any
	raw         map[string]skx9RawFile

	status    int
	errorBody string
}

func skx9Skill(version int, contentHash string) *skx9ServedSkill {
	return &skx9ServedSkill{version: version, contentHash: contentHash, raw: map[string]skx9RawFile{}}
}

func skx9FailingSkill(status int, errorBody string) *skx9ServedSkill {
	return &skx9ServedSkill{status: status, errorBody: errorBody}
}

// withText mirrors SkillFileRead for a text file: digest and size are always
// present on the read wire, also for text. The raw route serves text too,
// which is how a runner that downloads text from it gets caught.
func (s *skx9ServedSkill) withText(path, content string, executable bool) *skx9ServedSkill {
	s.entries = append(s.entries, map[string]any{
		"path": path, "content": content, "binary": false, "content_base64": nil,
		"sha256": skx9Digest([]byte(content)), "size": len(content), "executable": executable,
	})
	s.raw[path] = skx9RawFile{body: []byte(content)}
	return s
}

func (s *skx9ServedSkill) withBinary(path string, payload []byte, executable bool) *skx9ServedSkill {
	s.entries = append(s.entries, map[string]any{
		"path": path, "content": nil, "binary": true, "content_base64": nil,
		"sha256": skx9Digest(payload), "size": len(payload), "executable": executable,
	})
	s.raw[path] = skx9RawFile{body: payload}
	return s
}

func (s *skx9ServedSkill) manifestEntry(t *testing.T, path string) map[string]any {
	t.Helper()
	for _, entry := range s.entries {
		if entry["path"] == path {
			return entry
		}
	}
	t.Fatalf("served skill has no manifest entry for %s", path)
	return nil
}

func skx9AssertFileBytes(t *testing.T, path string, want []byte, why string) {
	t.Helper()
	got, err := os.ReadFile(path)
	if err != nil {
		t.Errorf("%s: reading %s: %v", why, path, err)
		return
	}
	if !bytes.Equal(got, want) {
		t.Errorf("%s: %s = % x, want % x", why, path, got, want)
	}
}

func skx9AssertMode(t *testing.T, path string, want os.FileMode) {
	t.Helper()
	if runtime.GOOS == "windows" {
		return // no POSIX executable bit to assert
	}
	skx8AssertMode(t, path, want)
}

// skx9AssertHoldsNoFiles fails on any regular file under root. A missing root
// holds nothing; empty directories are scaffolding and do not count.
func skx9AssertHoldsNoFiles(t *testing.T, root, why string) {
	t.Helper()
	err := filepath.WalkDir(root, func(path string, entry os.DirEntry, err error) error {
		if err != nil {
			if os.IsNotExist(err) {
				return nil
			}
			return err
		}
		if !entry.IsDir() {
			t.Errorf("%s: found %s", why, path)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("walking %s: %v", root, err)
	}
}

func skx9AssertEmptyDir(t *testing.T, dir, why string) {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("reading %s: %v", dir, err)
	}
	names := make([]string, 0, len(entries))
	for _, entry := range entries {
		names = append(names, entry.Name())
	}
	if len(names) != 0 {
		t.Errorf("%s: %s holds %v, want nothing", why, dir, names)
	}
}

func skx9FileSet(t *testing.T, root string) []string {
	t.Helper()
	paths := []string{}
	for rel, content := range skx8TreeSnapshot(t, root) {
		if content != "<dir>" {
			paths = append(paths, filepath.ToSlash(rel))
		}
	}
	sort.Strings(paths)
	return paths
}

// The fonts skill: text and binary side by side, each with and without the
// executable flag, and one binary below nested directories.
func skx9FontsSkill(contentHash string) *skx9ServedSkill {
	return skx9Skill(3, contentHash).
		withText("SKILL.md", "# Fonts\n", false).
		withText("scripts/install.sh", "#!/bin/sh\necho install\n", true).
		withBinary(skx9GlyphsPath, skx9GlyphBytes, false).
		withBinary(skx9ToolPath, skx9ToolBytes, true).
		withBinary(skx9BoldPath, skx9BoldBytes, false)
}

var skx9FontsFileSet = []string{
	"SKILL.md", skx9GlyphsPath, skx9BoldPath, skx9ToolPath, "scripts/install.sh",
}

var skx9FontsBinaryRequests = []string{
	"fonts/" + skx9GlyphsPath, "fonts/" + skx9BoldPath, "fonts/" + skx9ToolPath,
}

func skx9AssertFontsSkill(t *testing.T, skillDir, why string) {
	t.Helper()
	skx9AssertFileBytes(t, filepath.Join(skillDir, "assets", "glyphs.bin"), skx9GlyphBytes, why)
	skx9AssertFileBytes(t, filepath.Join(skillDir, "bin", "subset-tool"), skx9ToolBytes, why)
	skx9AssertFileBytes(t, filepath.Join(skillDir, "assets", "weights", "bold", "glyphs.bin"), skx9BoldBytes, why)
	skx8AssertFileContent(t, filepath.Join(skillDir, "SKILL.md"), "# Fonts\n", why)
	skx8AssertFileContent(t, filepath.Join(skillDir, "scripts", "install.sh"), "#!/bin/sh\necho install\n", why)

	skx9AssertMode(t, filepath.Join(skillDir, "assets", "glyphs.bin"), 0o644)
	skx9AssertMode(t, filepath.Join(skillDir, "assets", "weights", "bold", "glyphs.bin"), 0o644)
	skx9AssertMode(t, filepath.Join(skillDir, "bin", "subset-tool"), 0o755)
	skx9AssertMode(t, filepath.Join(skillDir, "SKILL.md"), 0o644)
	skx9AssertMode(t, filepath.Join(skillDir, "scripts", "install.sh"), 0o755)
}

func skx9FontsManifest(contentHash string) []valaris.AssignmentSkill {
	return []valaris.AssignmentSkill{{Slug: "fonts", Name: "Fonts", Version: 3, ContentHash: contentHash}}
}

func TestSkillBinary_FixturesAreNotText(t *testing.T) {
	fixtures := map[string][]byte{
		"glyphs": skx9GlyphBytes, "tool": skx9ToolBytes, "bold": skx9BoldBytes, "forged glyphs": skx9ForgedGlyphBytes,
	}
	for name, payload := range fixtures {
		if utf8.Valid(payload) {
			t.Errorf("%s fixture is valid UTF-8, so it would not exercise the binary path", name)
		}
		if bytes.IndexByte(payload, 0) < 0 {
			t.Errorf("%s fixture has no NUL byte", name)
		}
	}
	if len(skx9ForgedGlyphBytes) != len(skx9GlyphBytes) || bytes.Equal(skx9ForgedGlyphBytes, skx9GlyphBytes) {
		t.Error("the forged glyphs must differ from the glyphs in content only, not in length")
	}
}

// --- the served backend ------------------------------------------------------

// skx9Backend answers the two skill routes the way the SKX-9 backend does.
// The version route refuses a request without `binary` (409, the old-client
// refusal) and, because this runner must never download bytes inline, also
// one that asks for `binary=base64`. It also serves a board's effective
// skills, which loop mode reads.
type skx9Backend struct {
	srv *httptest.Server

	mu          sync.Mutex
	served      map[string]*skx9ServedSkill // keyed by skill slug
	boardSkills []valaris.AssignmentSkill

	manifestFetches map[string]int
	// rawFetches holds one "<slug>/<file path>" per raw file request, as the
	// server resolved the path.
	rawFetches        []string
	rawFetchesWithKey int
}

func newSkx9Backend(t *testing.T, served map[string]*skx9ServedSkill) *skx9Backend {
	t.Helper()
	backend := &skx9Backend{served: served, manifestFetches: map[string]int{}}
	backend.srv = httptest.NewServer(http.HandlerFunc(backend.handle))
	t.Cleanup(backend.srv.Close)
	return backend
}

func (b *skx9Backend) handle(w http.ResponseWriter, r *http.Request) {
	if serveDefaultPlatformConfig(w, r) {
		return
	}
	b.mu.Lock()
	defer b.mu.Unlock()

	// /api/workspaces/{ws}/skills/{slug}/versions/{n}[/files/{path...}]
	segments := strings.Split(r.URL.Path, "/")
	isVersionRoute := len(segments) >= 8 && segments[4] == "skills" && segments[6] == "versions"
	switch {
	case isVersionRoute && len(segments) == 8:
		b.serveManifest(w, r, segments[5])
	case isVersionRoute && len(segments) > 9 && segments[8] == "files":
		b.serveRawFile(w, r, segments[5], strings.Join(segments[9:], "/"))
	case r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/skills"):
		skills := b.boardSkills
		if skills == nil {
			skills = []valaris.AssignmentSkill{}
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"skills": skills})
	default:
		_, _ = w.Write([]byte("{}"))
	}
}

func (b *skx9Backend) serveManifest(w http.ResponseWriter, r *http.Request, slug string) {
	b.manifestFetches[slug]++
	skill, ok := b.served[slug]
	switch {
	case !ok:
		w.WriteHeader(http.StatusNotFound)
		_, _ = w.Write([]byte(`{"detail":"Skill not found","error_code":"not_found"}`))
	case skill.status != 0:
		w.WriteHeader(skill.status)
		_, _ = w.Write([]byte(skill.errorBody))
	case r.URL.Query().Get("binary") == "":
		w.WriteHeader(http.StatusConflict)
		_, _ = w.Write([]byte(skx9NewerClientRefusal))
	case r.URL.Query().Get("binary") != "manifest":
		w.WriteHeader(http.StatusBadRequest)
		_, _ = w.Write([]byte(skx9InlineBytesRefusal))
	default:
		_ = json.NewEncoder(w).Encode(map[string]any{
			"version": skill.version, "content_hash": skill.contentHash, "files": skill.entries,
		})
	}
}

func (b *skx9Backend) serveRawFile(w http.ResponseWriter, r *http.Request, slug, path string) {
	b.rawFetches = append(b.rawFetches, slug+"/"+path)
	if r.Header.Get("Authorization") == "Bearer vlr_test" {
		b.rawFetchesWithKey++
	}
	skill, ok := b.served[slug]
	file, held := skx9RawFile{}, false
	if ok {
		file, held = skill.raw[path]
	}
	switch {
	case !held:
		w.WriteHeader(http.StatusNotFound)
		_, _ = w.Write([]byte(`{"detail":"Skill file not found","error_code":"not_found"}`))
	case file.status != 0:
		w.WriteHeader(file.status)
		_, _ = w.Write([]byte(`{"detail":"raw file route failed"}`))
	default:
		w.Header().Set("Content-Type", "application/octet-stream")
		_, _ = w.Write(file.body)
	}
}

func (b *skx9Backend) serve(slug string, skill *skx9ServedSkill) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.served[slug] = skill
}

func (b *skx9Backend) bindToBoard(skills ...valaris.AssignmentSkill) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.boardSkills = skills
}

func (b *skx9Backend) manifestFetchCount(slug string) int {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.manifestFetches[slug]
}

func (b *skx9Backend) rawFileRequests() []string {
	b.mu.Lock()
	defer b.mu.Unlock()
	requests := append([]string{}, b.rawFetches...)
	sort.Strings(requests)
	return requests
}

func (b *skx9Backend) skillRequestCount() int {
	b.mu.Lock()
	defer b.mu.Unlock()
	total := len(b.rawFetches)
	for _, n := range b.manifestFetches {
		total += n
	}
	return total
}

func (b *skx9Backend) assertEveryRawFetchCarriedTheKey(t *testing.T) {
	t.Helper()
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.rawFetchesWithKey != len(b.rawFetches) {
		t.Errorf("%d of %d raw file requests carried the API key, want all", b.rawFetchesWithKey, len(b.rawFetches))
	}
}

func skx9Materializer(t *testing.T, backend *skx9Backend) *skillsMaterializer {
	t.Helper()
	return newTestMaterializer(t, testClientWithURL(backend.srv.URL))
}

func skx9SortedCopy(values []string) []string {
	sorted := append([]string{}, values...)
	sort.Strings(sorted)
	return sorted
}

// --- materializer ------------------------------------------------------------

func TestSkillBinary_BytesLandVerbatimInCacheAndWorktree(t *testing.T) {
	const contentHash = "hash-fonts"
	backend := newSkx9Backend(t, map[string]*skx9ServedSkill{"fonts": skx9FontsSkill(contentHash)})
	m := skx9Materializer(t, backend)
	destRoot := t.TempDir()

	dirs, err := m.Materialize(context.Background(), "default", skx9FontsManifest(contentHash), destRoot, ".claude/skills")
	if err != nil {
		t.Fatalf("Materialize: %v", err)
	}
	if !reflect.DeepEqual(dirs, []string{".claude/skills/fonts"}) {
		t.Errorf("materialized dirs = %v, want the fonts skill", dirs)
	}

	skillDir := filepath.Join(destRoot, ".claude", "skills", "fonts")
	skx9AssertFontsSkill(t, skillDir, "worktree")
	if got := skx9FileSet(t, skillDir); !reflect.DeepEqual(got, skx9SortedCopy(skx9FontsFileSet)) {
		t.Errorf("worktree skill holds %v, want exactly the published files %v", got, skx9SortedCopy(skx9FontsFileSet))
	}

	cacheEntry := filepath.Join(m.cacheDir, skillsCacheNamespace, contentHash, "fonts")
	skx9AssertFileBytes(t, filepath.Join(cacheEntry, "assets", "glyphs.bin"), skx9GlyphBytes, "cache")
	skx9AssertFileBytes(t, filepath.Join(cacheEntry, "bin", "subset-tool"), skx9ToolBytes, "cache")
	skx9AssertFileBytes(t, filepath.Join(cacheEntry, "assets", "weights", "bold", "glyphs.bin"), skx9BoldBytes, "cache")
	skx8AssertFileContent(t, filepath.Join(cacheEntry, "SKILL.md"), "# Fonts\n", "cache")
	skx9AssertMode(t, filepath.Join(cacheEntry, "bin", "subset-tool"), 0o755)
	skx9AssertMode(t, filepath.Join(cacheEntry, "assets", "glyphs.bin"), 0o644)
	if _, err := os.Stat(filepath.Join(cacheEntry, cacheCompleteMarker)); err != nil {
		t.Errorf("verified skill has no %s in its cache entry: %v", cacheCompleteMarker, err)
	}
}

func TestSkillBinary_EachBinaryIsFetchedOnceFromTheRawRouteAndTextNever(t *testing.T) {
	const contentHash = "hash-fonts-transport"
	backend := newSkx9Backend(t, map[string]*skx9ServedSkill{"fonts": skx9FontsSkill(contentHash)})
	m := skx9Materializer(t, backend)

	if _, err := m.Materialize(context.Background(), "default", skx9FontsManifest(contentHash), t.TempDir(), ".claude/skills"); err != nil {
		t.Fatalf("Materialize: %v", err)
	}

	if n := backend.manifestFetchCount("fonts"); n != 1 {
		t.Errorf("version route requested %d times, want 1", n)
	}
	if got, want := backend.rawFileRequests(), skx9SortedCopy(skx9FontsBinaryRequests); !reflect.DeepEqual(got, want) {
		t.Errorf("raw file requests = %v, want one per binary and none for text: %v", got, want)
	}
	backend.assertEveryRawFetchCarriedTheKey(t)
}

func TestSkillBinary_TextOnlySkillMakesNoRawFileRequest(t *testing.T) {
	const contentHash = "hash-plain-no-raw"
	backend := newSkx9Backend(t, map[string]*skx9ServedSkill{
		"plain": skx9Skill(1, contentHash).
			withText("SKILL.md", "# Plain\n", false).
			withText("scripts/run.sh", "#!/bin/sh\n", true),
	})
	m := skx9Materializer(t, backend)
	destRoot := t.TempDir()
	manifest := []valaris.AssignmentSkill{{Slug: "plain", Version: 1, ContentHash: contentHash}}

	if _, err := m.Materialize(context.Background(), "default", manifest, destRoot, skx8ClaudeRoot); err != nil {
		t.Fatalf("Materialize: %v", err)
	}

	skx8AssertFileContent(t, filepath.Join(destRoot, ".claude", "skills", "plain", "SKILL.md"), "# Plain\n", "worktree")
	skx9AssertMode(t, filepath.Join(destRoot, ".claude", "skills", "plain", "scripts", "run.sh"), 0o755)
	if got := backend.rawFileRequests(); len(got) != 0 {
		t.Errorf("raw file requests = %v, want none for a skill without binaries", got)
	}
}

func TestSkillBinary_BinaryPathWithSpaceAndHashIsFetchedAndWritten(t *testing.T) {
	const contentHash = "hash-fonts-awkward-path"
	const awkwardPath = "assets/display fonts/Bold #1.bin"
	backend := newSkx9Backend(t, map[string]*skx9ServedSkill{
		"fonts": skx9Skill(3, contentHash).
			withText("SKILL.md", "# Fonts\n", false).
			withBinary(awkwardPath, skx9BoldBytes, false),
	})
	m := skx9Materializer(t, backend)
	destRoot := t.TempDir()

	if _, err := m.Materialize(context.Background(), "default", skx9FontsManifest(contentHash), destRoot, ".claude/skills"); err != nil {
		t.Fatalf("Materialize: %v", err)
	}

	skx9AssertFileBytes(t,
		filepath.Join(destRoot, ".claude", "skills", "fonts", "assets", "display fonts", "Bold #1.bin"),
		skx9BoldBytes, "worktree")
	if got, want := backend.rawFileRequests(), []string{"fonts/" + awkwardPath}; !reflect.DeepEqual(got, want) {
		t.Errorf("raw file requests = %v, want %v", got, want)
	}
}

func TestSkillBinary_SecondMaterializationMakesNoRequests(t *testing.T) {
	const contentHash = "hash-fonts-cached"
	backend := newSkx9Backend(t, map[string]*skx9ServedSkill{"fonts": skx9FontsSkill(contentHash)})
	m := skx9Materializer(t, backend)

	firstRoot, secondRoot := t.TempDir(), t.TempDir()
	if _, err := m.Materialize(context.Background(), "default", skx9FontsManifest(contentHash), firstRoot, ".claude/skills"); err != nil {
		t.Fatalf("first Materialize: %v", err)
	}
	skx9AssertFontsSkill(t, filepath.Join(firstRoot, ".claude", "skills", "fonts"), "first worktree")
	requestsAfterFirst := backend.skillRequestCount()

	if _, err := m.Materialize(context.Background(), "default", skx9FontsManifest(contentHash), secondRoot, ".claude/skills"); err != nil {
		t.Fatalf("second Materialize: %v", err)
	}
	skx9AssertFontsSkill(t, filepath.Join(secondRoot, ".claude", "skills", "fonts"), "second worktree")

	if got := backend.skillRequestCount(); got != requestsAfterFirst {
		t.Errorf("the second materialization made %d request(s), want none: the same content hash is served from the cache",
			got-requestsAfterFirst)
	}
}

func TestSkillBinary_RematerializingTheSameWorktreeKeepsBytesAndModes(t *testing.T) {
	const contentHash = "hash-fonts-rerun"
	backend := newSkx9Backend(t, map[string]*skx9ServedSkill{"fonts": skx9FontsSkill(contentHash)})
	m := skx9Materializer(t, backend)
	destRoot := t.TempDir()

	for pass := 1; pass <= 2; pass++ {
		if _, err := m.Materialize(context.Background(), "default", skx9FontsManifest(contentHash), destRoot, ".claude/skills"); err != nil {
			t.Fatalf("Materialize pass %d: %v", pass, err)
		}
		skx9AssertFontsSkill(t, filepath.Join(destRoot, ".claude", "skills", "fonts"), fmt.Sprintf("pass %d", pass))
	}
}

// skx9UnverifiableGlyphs lists every way the glyphs binary of the fonts skill
// can fail verification. Each corrupts a well-formed served skill in place.
var skx9UnverifiableGlyphs = []struct {
	name    string
	corrupt func(t *testing.T, skill *skx9ServedSkill)
	// wantIn is a fragment the error must carry besides the skill's name.
	wantIn string
}{
	{"served bytes hash to another digest", func(_ *testing.T, skill *skx9ServedSkill) {
		skill.raw[skx9GlyphsPath] = skx9RawFile{body: skx9ForgedGlyphBytes}
	}, ""},
	{"body shorter than the announced size", func(_ *testing.T, skill *skx9ServedSkill) {
		skill.raw[skx9GlyphsPath] = skx9RawFile{body: skx9GlyphBytes[:len(skx9GlyphBytes)-3]}
	}, ""},
	{"empty body", func(_ *testing.T, skill *skx9ServedSkill) {
		skill.raw[skx9GlyphsPath] = skx9RawFile{body: nil}
	}, ""},
	// The first `size` bytes are the published ones: a reader that stops at
	// the announced size without looking further would accept this.
	{"body longer than the announced size", func(_ *testing.T, skill *skx9ServedSkill) {
		skill.raw[skx9GlyphsPath] = skx9RawFile{body: append(append([]byte{}, skx9GlyphBytes...), 0x00)}
	}, ""},
	{"announced size smaller than the published bytes", func(t *testing.T, skill *skx9ServedSkill) {
		skill.manifestEntry(t, skx9GlyphsPath)["size"] = len(skx9GlyphBytes) - 1
	}, ""},
	{"announced size larger than the published bytes", func(t *testing.T, skill *skx9ServedSkill) {
		skill.manifestEntry(t, skx9GlyphsPath)["size"] = len(skx9GlyphBytes) + 1
	}, ""},
	{"raw file route answers 404", func(_ *testing.T, skill *skx9ServedSkill) {
		skill.raw[skx9GlyphsPath] = skx9RawFile{status: http.StatusNotFound}
	}, "404"},
	{"raw file route answers 500", func(_ *testing.T, skill *skx9ServedSkill) {
		skill.raw[skx9GlyphsPath] = skx9RawFile{status: http.StatusInternalServerError}
	}, "500"},
	{"manifest digest of different bytes", func(t *testing.T, skill *skx9ServedSkill) {
		skill.manifestEntry(t, skx9GlyphsPath)["sha256"] = skx9Digest(skx9ToolBytes)
	}, ""},
	{"truncated manifest digest", func(t *testing.T, skill *skx9ServedSkill) {
		skill.manifestEntry(t, skx9GlyphsPath)["sha256"] = skx9Digest(skx9GlyphBytes)[:32]
	}, ""},
	{"empty manifest digest", func(t *testing.T, skill *skx9ServedSkill) {
		skill.manifestEntry(t, skx9GlyphsPath)["sha256"] = ""
	}, ""},
	{"digest missing from the manifest entry", func(t *testing.T, skill *skx9ServedSkill) {
		delete(skill.manifestEntry(t, skx9GlyphsPath), "sha256")
	}, ""},
}

func TestSkillBinary_UnverifiableBinaryFailsTheWholeSkill(t *testing.T) {
	for index, tc := range skx9UnverifiableGlyphs {
		t.Run(tc.name, func(t *testing.T) {
			contentHash := fmt.Sprintf("hash-fonts-unverifiable-%d", index)
			broken := skx9FontsSkill(contentHash)
			tc.corrupt(t, broken)
			backend := newSkx9Backend(t, map[string]*skx9ServedSkill{"fonts": broken})
			m := skx9Materializer(t, backend)
			destRoot := t.TempDir()

			dirs, err := m.Materialize(context.Background(), "default", skx9FontsManifest(contentHash), destRoot, ".claude/skills")
			if err == nil {
				t.Fatal("Materialize succeeded with a binary it could not verify, want the skill to fail")
			}
			if !strings.Contains(err.Error(), "fonts") || !strings.Contains(err.Error(), tc.wantIn) {
				t.Errorf("error = %v, want it to name the failing skill and carry %q", err, tc.wantIn)
			}
			if strings.Contains(err.Error(), "inline_bytes_requested") {
				t.Errorf("error = %v: the runner asked for binary=base64 instead of binary=manifest", err)
			}
			if len(dirs) != 0 {
				t.Errorf("materialized dirs = %v, want none", dirs)
			}

			skx9AssertEmptyDir(t, destRoot, "worktree after a refused skill")
			skx8AssertPathAbsent(t, filepath.Join(m.cacheDir, skillsCacheNamespace, contentHash, "fonts"),
				"cache entry of a refused skill")
			skx9AssertHoldsNoFiles(t, m.cacheDir, "cache after a refused skill (no entry, no "+cacheCompleteMarker+", no staging leftovers)")

			// Nothing was cached, so the corrected version is fetched again
			// and lands whole.
			backend.serve("fonts", skx9FontsSkill(contentHash))
			if _, err := m.Materialize(context.Background(), "default", skx9FontsManifest(contentHash), destRoot, ".claude/skills"); err != nil {
				t.Fatalf("Materialize after the served version was corrected: %v", err)
			}
			skx9AssertFontsSkill(t, filepath.Join(destRoot, ".claude", "skills", "fonts"), "after correction")
			if n := backend.manifestFetchCount("fonts"); n != 2 {
				t.Errorf("version route requested %d times, want 2: the refused attempt must not have left a cache hit", n)
			}
		})
	}
}

func TestSkillBinary_UnverifiableBinaryKeepsEarlierSkillsOnly(t *testing.T) {
	// Materialize stops at the first skill it cannot place; what it reports
	// and records must be exactly the skills that are whole on disk.
	const goodHash, brokenHash = "hash-logo-before-broken", "hash-fonts-broken-second"
	broken := skx9FontsSkill(brokenHash)
	broken.raw[skx9GlyphsPath] = skx9RawFile{body: skx9ForgedGlyphBytes}
	backend := newSkx9Backend(t, map[string]*skx9ServedSkill{
		"logo": skx9Skill(1, goodHash).
			withText("SKILL.md", "# Logo\n", false).
			withBinary("assets/logo.bin", skx9ToolBytes, false),
		"fonts": broken,
	})
	m := skx9Materializer(t, backend)
	destRoot := t.TempDir()
	manifest := []valaris.AssignmentSkill{
		{Slug: "logo", Version: 1, ContentHash: goodHash},
		{Slug: "fonts", Version: 3, ContentHash: brokenHash},
	}

	dirs, err := m.Materialize(context.Background(), "default", manifest, destRoot, skx8ClaudeRoot)
	if err == nil {
		t.Fatal("Materialize succeeded although the second skill carries an unverifiable binary")
	}
	if !reflect.DeepEqual(dirs, []string{".claude/skills/logo"}) {
		t.Errorf("materialized dirs = %v, want only the skill placed before the failure", dirs)
	}
	skx8AssertSkillPresent(t, destRoot, skx8ClaudeRoot, "logo")
	skx9AssertFileBytes(t, filepath.Join(destRoot, ".claude", "skills", "logo", "assets", "logo.bin"), skx9ToolBytes, "earlier skill")
	skx8AssertSkillAbsent(t, destRoot, skx8ClaudeRoot, "fonts")
	skx8AssertManaged(t, destRoot, skx8ClaudeRoot, "logo")
}

func TestSkillBinary_VersionFetchFailureLeavesNoSkillDirAndNoCacheEntry(t *testing.T) {
	cases := []struct {
		name   string
		served *skx9ServedSkill
		wantIn string
	}{
		{
			"backend refuses an outdated client",
			skx9FailingSkill(http.StatusConflict, skx9NewerClientRefusal),
			"binary_files_need_newer_client",
		},
		{"backend is down", skx9FailingSkill(http.StatusBadGateway, `{"detail":"bad gateway"}`), "502"},
		{"skill version does not exist", nil, "404"},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			served := map[string]*skx9ServedSkill{}
			if tc.served != nil {
				served["fonts"] = tc.served
			}
			backend := newSkx9Backend(t, served)
			m := skx9Materializer(t, backend)
			destRoot := t.TempDir()

			dirs, err := m.Materialize(context.Background(), "default", skx9FontsManifest("hash-fonts-unfetchable"), destRoot, ".claude/skills")
			if err == nil {
				t.Fatal("Materialize succeeded although the version could not be fetched")
			}
			if !strings.Contains(err.Error(), "fonts") || !strings.Contains(err.Error(), tc.wantIn) {
				t.Errorf("error = %v, want it to name the skill and carry %q", err, tc.wantIn)
			}
			if len(dirs) != 0 {
				t.Errorf("materialized dirs = %v, want none", dirs)
			}
			if got := backend.rawFileRequests(); len(got) != 0 {
				t.Errorf("raw file requests = %v, want none without a manifest", got)
			}
			skx9AssertEmptyDir(t, destRoot, "worktree after a failed fetch")
			skx9AssertHoldsNoFiles(t, m.cacheDir, "cache after a failed fetch")
		})
	}
}

func TestSkillBinary_TransportFailureLeavesNoSkillDirAndNoCacheEntry(t *testing.T) {
	backend := newSkx9Backend(t, map[string]*skx9ServedSkill{"fonts": skx9FontsSkill("hash-fonts-unreachable")})
	m := skx9Materializer(t, backend)
	backend.srv.Close()
	destRoot := t.TempDir()

	dirs, err := m.Materialize(context.Background(), "default", skx9FontsManifest("hash-fonts-unreachable"), destRoot, ".claude/skills")
	if err == nil {
		t.Fatal("Materialize succeeded although the backend is unreachable")
	}
	if !strings.Contains(err.Error(), "fonts") {
		t.Errorf("error = %v, want it to name the skill", err)
	}
	if len(dirs) != 0 {
		t.Errorf("materialized dirs = %v, want none", dirs)
	}
	skx9AssertEmptyDir(t, destRoot, "worktree after a failed fetch")
	skx9AssertHoldsNoFiles(t, m.cacheDir, "cache after a failed fetch")
}

func TestSkillBinary_RejectsBinaryPathEscapingTheSkillDir(t *testing.T) {
	// Four levels up from the cache staging dir and from the worktree skill
	// dir both stay inside the sandbox, so a write that got through would be
	// found by the walk below instead of landing somewhere unobserved.
	cases := []struct {
		name string
		path func(sandbox string) string
	}{
		{"parent traversal", func(string) string { return "../../../../escaped.bin" }},
		{"traversal behind a real directory", func(string) string { return "assets/../../../../../escaped.bin" }},
		{"absolute path", func(sandbox string) string { return filepath.Join(sandbox, "absolute.bin") }},
	}

	for index, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			sandbox := t.TempDir()
			destRoot := filepath.Join(sandbox, "work", "tree")
			if err := os.MkdirAll(destRoot, 0o755); err != nil {
				t.Fatal(err)
			}
			contentHash := fmt.Sprintf("hash-fonts-escape-%d", index)
			backend := newSkx9Backend(t, map[string]*skx9ServedSkill{
				"fonts": skx9Skill(3, contentHash).
					withText("SKILL.md", "# Fonts\n", false).
					withBinary(tc.path(sandbox), skx9GlyphBytes, true),
			})
			m := &skillsMaterializer{
				fetcher:  testClientWithURL(backend.srv.URL),
				cacheDir: filepath.Join(sandbox, "cache", "skills-cache"),
			}

			_, err := m.Materialize(context.Background(), "default", skx9FontsManifest(contentHash), destRoot, ".claude/skills")
			if err == nil {
				t.Fatal("Materialize accepted a binary path escaping the skill dir, want an error")
			}
			if !strings.Contains(err.Error(), "escapes") {
				t.Errorf("error = %v, want it to name the escape", err)
			}
			// The path is refused as read from the manifest: asking the
			// backend for it would mean building a URL out of it first.
			if got := backend.rawFileRequests(); len(got) != 0 {
				t.Errorf("raw file requests = %v, want none for a path that is refused", got)
			}
			skx9AssertHoldsNoFiles(t, sandbox, "a refused binary path must write nothing, inside or outside the skill dir")
		})
	}
}

// --- pipeline ----------------------------------------------------------------

// The pipeline step and loop mode share the package-wide cache, so every test
// below uses content hashes no other test serves.

func TestKindSkillsSetup_BinarySkillReachesTheWorktreeVerbatim(t *testing.T) {
	const contentHash = "hash-skx9-pipeline-fonts"
	backend := newSkx9Backend(t, map[string]*skx9ServedSkill{"fonts": skx9FontsSkill(contentHash)})
	loop := newLoopForKindTest(t, backend.srv.URL)
	loop.provider = llm.NewClaudeCLI()
	repoDir := initGitRepo(t)

	ws := skillsWalkState(t, loop, repoDir, skx9FontsManifest(contentHash))
	if _, _, err := lifecycleSkillsSetup(context.Background(), ws, skillsStep()); err != nil {
		t.Fatalf("skills_setup: %v", err)
	}

	skx9AssertFontsSkill(t, filepath.Join(repoDir, ".claude", "skills", "fonts"), "pipeline worktree")
	skx8AssertManaged(t, repoDir, skx8ClaudeRoot, "fonts")
	if got, want := backend.rawFileRequests(), skx9SortedCopy(skx9FontsBinaryRequests); !reflect.DeepEqual(got, want) {
		t.Errorf("raw file requests = %v, want one per binary: %v", got, want)
	}
	backend.assertEveryRawFetchCarriedTheKey(t)
	if status := gitStatusPorcelain(t, repoDir); status != "" {
		t.Errorf("git status = %q, want the binary files hidden from git like any skill file", status)
	}

	wrapped, _ := ws.Get("git_cleanup")
	cleanup, ok := wrapped.(func())
	if !ok {
		t.Fatalf("git_cleanup = %T, want func()", wrapped)
	}
	cleanup()
	skx8AssertPathAbsent(t, filepath.Join(repoDir, ".claude"), "skill with binaries after the card's cleanup")
}

func TestKindSkillsSetup_UnusableBinarySkillFailsTheStepAndLeavesNothing(t *testing.T) {
	cases := []struct {
		name string
		// broken builds the failing skill for its content hash.
		broken func(contentHash string) *skx9ServedSkill
		wantIn string
	}{
		{
			"backend refuses an outdated client",
			func(string) *skx9ServedSkill {
				return skx9FailingSkill(http.StatusConflict, skx9NewerClientRefusal)
			},
			"binary_files_need_newer_client",
		},
		{
			"version fetch answers 500",
			func(string) *skx9ServedSkill {
				return skx9FailingSkill(http.StatusInternalServerError, `{"detail":"boom"}`)
			},
			"500",
		},
		{
			"served bytes do not match their digest",
			func(contentHash string) *skx9ServedSkill {
				skill := skx9FontsSkill(contentHash)
				skill.raw[skx9GlyphsPath] = skx9RawFile{body: skx9ForgedGlyphBytes}
				return skill
			},
			"fonts",
		},
		{
			"served body is longer than announced",
			func(contentHash string) *skx9ServedSkill {
				skill := skx9FontsSkill(contentHash)
				skill.raw[skx9GlyphsPath] = skx9RawFile{body: append(append([]byte{}, skx9GlyphBytes...), 0x00)}
				return skill
			},
			"fonts",
		},
		{
			"raw file route answers 404",
			func(contentHash string) *skx9ServedSkill {
				skill := skx9FontsSkill(contentHash)
				skill.raw[skx9ToolPath] = skx9RawFile{status: http.StatusNotFound}
				return skill
			},
			"404",
		},
	}

	for index, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			okHash := fmt.Sprintf("hash-skx9-setup-failure-%d-ok", index)
			brokenHash := fmt.Sprintf("hash-skx9-setup-failure-%d-broken", index)
			backend := newSkx9Backend(t, map[string]*skx9ServedSkill{
				"first-ok": skx9Skill(1, okHash).
					withText("SKILL.md", "# First\n", false).
					withBinary("assets/logo.bin", skx9ToolBytes, false),
				"fonts": tc.broken(brokenHash),
			})
			loop := newLoopForKindTest(t, backend.srv.URL)
			loop.provider = llm.NewClaudeCLI()
			repoDir := initGitRepo(t)
			userSkill := filepath.Join(repoDir, ".claude", "skills", "my-own", "SKILL.md")
			skx8WriteFile(t, userSkill, "# Mine\n")

			manifest := []valaris.AssignmentSkill{
				{Slug: "first-ok", Version: 1, ContentHash: okHash},
				{Slug: "fonts", Version: 3, ContentHash: brokenHash},
			}
			ws := skillsWalkState(t, loop, repoDir, manifest)
			originalCleanupRan := false
			ws.Set("git_cleanup", func() { originalCleanupRan = true })

			_, _, err := lifecycleSkillsSetup(context.Background(), ws, skillsStep())
			if err == nil {
				t.Fatal("skills_setup succeeded although the fonts skill could not be materialized")
			}
			if !strings.Contains(err.Error(), "fonts") || !strings.Contains(err.Error(), tc.wantIn) {
				t.Errorf("error = %v, want it to name the skill and carry %q", err, tc.wantIn)
			}
			// The earlier skill's binary was downloaded: the step failed on
			// the fonts skill and not before it.
			if got := backend.rawFileRequests(); len(got) == 0 || got[0] != "first-ok/assets/logo.bin" {
				t.Errorf("raw file requests = %v, want the first skill's binary fetched before the failure", got)
			}
			// Not even for a moment: the agent session must never be able to
			// start against a hollow skill directory.
			skx8AssertSkillAbsent(t, repoDir, skx8ClaudeRoot, "fonts")

			// Whether the step undoes the earlier skill on the spot or leaves
			// it to the walk's cleanup is its choice; after that cleanup
			// nothing may remain.
			if wrapped, ok := ws.Get("git_cleanup"); ok {
				if cleanup, isFunc := wrapped.(func()); isFunc {
					cleanup()
				}
			}
			skx8AssertSkillAbsent(t, repoDir, skx8ClaudeRoot, "first-ok")
			skx8AssertSkillAbsent(t, repoDir, skx8ClaudeRoot, "fonts")
			skx8AssertPathAbsent(t, skx8MarkerPath(repoDir, skx8ClaudeRoot), "a failed step must not leave its marker for the next card")
			skx8AssertFileContent(t, userSkill, "# Mine\n", "user-created skill")
			if !originalCleanupRan {
				t.Error("the git cleanup stashed before the step was lost")
			}
			skx9AssertHoldsNoFiles(t, filepath.Join(skillsCacheDirOverride, skillsCacheNamespace, brokenHash),
				"shared cache after a failed skill")
		})
	}
}

// --- loop mode ---------------------------------------------------------------

func TestLoopSkills_BinarySkillIsMarkedAndReconciledLikeAnyOther(t *testing.T) {
	const fontsHash, plainHash = "hash-skx9-loop-fonts", "hash-skx9-loop-plain"
	backend := newSkx9Backend(t, map[string]*skx9ServedSkill{
		"fonts": skx9FontsSkill(fontsHash),
		"plain": skx9Skill(1, plainHash).withText("SKILL.md", "# Plain\n", false),
	})
	provider := llm.NewClaudeCLI()
	mode := NewLoopMode(testClientWithURL(backend.srv.URL), loopModeTestConfig(t), nil, provider, "acme", "board-1", "agent-1")
	workDir := t.TempDir()
	fonts := valaris.AssignmentSkill{Slug: "fonts", Name: "Fonts", Version: 3, ContentHash: fontsHash}
	plain := valaris.AssignmentSkill{Slug: "plain", Name: "Plain", Version: 1, ContentHash: plainHash}
	iterate := func(bound ...valaris.AssignmentSkill) {
		backend.bindToBoard(bound...)
		mode.materializeBoardSkills(context.Background(), provider, workDir)
	}
	fontsDir := filepath.Join(workDir, ".claude", "skills", "fonts")

	iterate(fonts, plain)
	skx9AssertFontsSkill(t, fontsDir, "first iteration")
	skx8AssertManaged(t, workDir, skx8ClaudeRoot, "fonts", "plain")
	for _, entry := range skx8ReadMarker(t, workDir, skx8ClaudeRoot).Skills {
		if entry.Slug == "fonts" && (entry.Version != 3 || entry.ContentHash != fontsHash) {
			t.Errorf("marker entry for fonts = %+v, want version 3 and content hash %q", entry, fontsHash)
		}
	}
	// The marker is the only bookkeeping: a per-file sidecar inside the skill
	// folder would change what the agent sees as the published skill.
	if got := skx9FileSet(t, fontsDir); !reflect.DeepEqual(got, skx9SortedCopy(skx9FontsFileSet)) {
		t.Errorf("fonts skill holds %v, want exactly the published files %v", got, skx9SortedCopy(skx9FontsFileSet))
	}

	iterate(fonts, plain)
	skx9AssertFontsSkill(t, fontsDir, "repeated iteration")
	if n := backend.manifestFetchCount("fonts"); n != 1 {
		t.Errorf("fonts version fetched %d times across two iterations, want 1", n)
	}
	if got, want := backend.rawFileRequests(), skx9SortedCopy(skx9FontsBinaryRequests); !reflect.DeepEqual(got, want) {
		t.Errorf("raw file requests across two iterations = %v, want each binary once: %v", got, want)
	}

	iterate(plain)
	skx8AssertSkillAbsent(t, workDir, skx8ClaudeRoot, "fonts")
	skx8AssertSkillPresent(t, workDir, skx8ClaudeRoot, "plain")
	skx8AssertManaged(t, workDir, skx8ClaudeRoot, "plain")

	iterate(fonts, plain)
	skx9AssertFontsSkill(t, fontsDir, "after rebinding")
	skx8AssertManaged(t, workDir, skx8ClaudeRoot, "fonts", "plain")
}
