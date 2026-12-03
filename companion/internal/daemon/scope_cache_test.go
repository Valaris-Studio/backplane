// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package daemon

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	"github.com/Valaris-Studio/backplane/companion/internal/policy"
	"github.com/Valaris-Studio/backplane/companion/internal/scope"
	"github.com/Valaris-Studio/backplane/companion/internal/state"
	"github.com/Valaris-Studio/backplane/companion/internal/store"
)

func scopeReadFixture(t testing.TB, mappings int) *Daemon {
	t.Helper()
	layout, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	cached := policy.Cached{RefreshedAt: now, Policy: policy.Policy{Installation: policy.Installation{ID: "device"}}}
	for i := range mappings {
		cached.Policy.Mappings = append(cached.Policy.Mappings, policy.Mapping{ID: fmt.Sprint(i), WorkspaceID: "w", RootPath: filepath.Join(layout.Root, fmt.Sprint(i)), Enabled: true, ContentLevel: "rich"})
	}
	if err := policy.Save(layout.Policy(), cached); err != nil {
		t.Fatal(err)
	}
	return New(Config{Layout: layout, InstallationID: "device", Now: func() time.Time { return now }})
}

func TestUnchangedScopeReadsDoNotAllocatePerMapping(t *testing.T) {
	measure := func(mappings int) float64 {
		d := scopeReadFixture(t, mappings)
		return testing.AllocsPerRun(20, func() {
			input, err := d.scopeInput()
			if err != nil || input.Policy == nil || len(input.Policy.Policy.Mappings) != mappings {
				t.Fatalf("scope: %v", err)
			}
		})
	}
	small, large := measure(1), measure(256)
	if large > small+20 {
		t.Fatalf("unchanged scope decodes mappings again: 1 mapping %.0f allocations; 256 mappings %.0f", small, large)
	}
}

func TestScopeReadReflectsPrivacyChangesImmediately(t *testing.T) {
	d := scopeReadFixture(t, 1)
	read := func() scope.Input {
		t.Helper()
		input, err := d.scopeInput()
		if err != nil {
			t.Fatal(err)
		}
		return input
	}
	read()
	write := func(path string, value any) {
		t.Helper()
		if err := store.WriteJSON(path, value); err != nil {
			t.Fatal(err)
		}
	}
	write(d.config.Layout.Preferences(), state.Preferences{Paused: true})
	if !read().LocalPaused {
		t.Fatal("pause not observed")
	}
	write(d.config.Layout.Preferences(), state.Preferences{IgnoredPaths: []string{"/private-project"}})
	if got := read(); got.LocalPaused || len(got.IgnoredPaths) != 1 {
		t.Fatal("preferences change not observed")
	}
	write(d.config.Layout.Admission(), state.Admission{Unauthorized: true, InstallationID: "device"})
	if !read().Unauthorized {
		t.Fatal("revocation not observed")
	}
	write(d.config.Layout.Discovered(), state.Discovered{Projects: []state.DiscoveredProject{{Project: scope.Project{Root: "/refused"}, Unmatched: true}}})
	if len(read().UnmatchedRoots) != 1 {
		t.Fatal("refused repository not observed")
	}
	cached := *read().Policy
	cached.Policy.Installation.Paused = true
	write(d.config.Layout.Policy(), cached)
	if !read().Policy.Policy.Installation.Paused {
		t.Fatal("server pause not observed")
	}
	if err := os.Remove(d.config.Layout.Policy()); err != nil {
		t.Fatal(err)
	}
	if read().Policy != nil {
		t.Fatal("removed policy still authorizes capture")
	}
	write(d.config.Layout.Policy(), cached)
	if read().Policy == nil {
		t.Fatal("restored policy not observed")
	}
	if err := os.WriteFile(d.config.Layout.Policy(), []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	if read().Policy != nil {
		t.Fatal("malformed policy still authorizes capture")
	}
}

func TestScopeReadRejectsChangedPermissionsAndSymlinks(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX permissions and symlinks")
	}
	d := scopeReadFixture(t, 1)
	path := d.config.Layout.Policy()
	if _, err := d.scopeInput(); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(path, 0o644); err != nil {
		t.Fatal(err)
	}
	if input, _ := d.scopeInput(); input.Policy != nil {
		t.Fatal("unsafe policy permissions accepted from cache")
	}
	if err := os.Chmod(path, 0o600); err != nil {
		t.Fatal(err)
	}
	if input, _ := d.scopeInput(); input.Policy == nil {
		t.Fatal("restored permissions not observed")
	}
	if err := os.Rename(path, path+".original"); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(path+".original", path); err != nil {
		t.Fatal(err)
	}
	if input, _ := d.scopeInput(); input.Policy != nil {
		t.Fatal("symlink accepted from cache")
	}
}

func TestScopeReadStillExpiresPolicyWithoutFileChanges(t *testing.T) {
	d := scopeReadFixture(t, 1)
	d.scopeInput()
	d.config.Now = func() time.Time { return now.Add(policy.TrustWindow + time.Second) }
	input, err := d.scopeInput()
	if err != nil || input.Policy == nil || scope.Admits(input) {
		t.Fatal("cached policy did not expire")
	}
}

func TestScopeReadObservesSameSizeAtomicReplacement(t *testing.T) {
	d := scopeReadFixture(t, 1)
	path := d.config.Layout.Policy()
	input, _ := d.scopeInput()
	info, _ := os.Stat(path)
	cached := *input.Policy
	cached.Policy.Mappings = append([]policy.Mapping(nil), cached.Policy.Mappings...)
	cached.Policy.Mappings[0].ID = "x"
	if err := policy.Save(path, cached); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(path, info.ModTime(), info.ModTime()); err != nil {
		t.Fatal(err)
	}
	input, err := d.scopeInput()
	if err != nil || input.Policy.Policy.Mappings[0].ID != "x" {
		t.Fatal("atomic replacement with equal size and time ignored")
	}
}

func BenchmarkDaemonScopeInput(b *testing.B) {
	d := scopeReadFixture(b, 128)
	b.ReportAllocs()
	b.ResetTimer()
	for b.Loop() {
		if _, err := d.scopeInput(); err != nil {
			b.Fatal(err)
		}
	}
}
