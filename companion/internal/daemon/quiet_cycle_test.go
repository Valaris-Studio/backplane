// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package daemon

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/Valaris-Studio/backplane/companion/internal/agent"
	"github.com/Valaris-Studio/backplane/companion/internal/agent/claudecode"
	"github.com/Valaris-Studio/backplane/companion/internal/policy"
	"github.com/Valaris-Studio/backplane/companion/internal/state"
	"github.com/Valaris-Studio/backplane/companion/internal/store"
)

func TestClosedCaptureWindowsStayIdleUntilResume(t *testing.T) {
	f := newFixture(t)
	f.setPaused(t, true)
	*f.clock = f.clock.Add(time.Second)
	f.tick(t)
	path := f.layout.CaptureWindows()
	closed, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	*f.clock = f.clock.Add(2 * windowPersistInterval)
	f.tick(t)
	idle, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if !os.SameFile(closed, idle) {
		t.Fatal("the unchanged, closed capture history was rewritten while paused")
	}
	f.setPaused(t, false)
	*f.clock = f.clock.Add(time.Second)
	f.tick(t)
	var saved captureWindows
	if err := store.ReadJSON(path, maxCaptureWindowBytes, &saved); err != nil {
		t.Fatal(err)
	}
	for _, windows := range saved.Windows {
		if windows[len(windows)-1].Open {
			return
		}
	}
	t.Fatal("resume did not persist the new capture window")
}

func TestFailedPausePersistenceRetriesEvenWithNoOpenWindows(t *testing.T) {
	f := newFixture(t)
	path := f.layout.CaptureWindows()
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(path, 0700); err != nil {
		t.Fatal(err)
	}
	f.setPaused(t, true)
	*f.clock = f.clock.Add(time.Second)
	if f.daemon.observeCaptureWindows() {
		t.Fatal("failed pause write reported durable")
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	*f.clock = f.clock.Add(time.Second)
	if !f.daemon.observeCaptureWindows() {
		t.Fatal("could not recover")
	}
	var saved captureWindows
	if err := store.ReadJSON(path, maxCaptureWindowBytes, &saved); err != nil {
		t.Fatalf("pause write was not retried: %v", err)
	}
	for _, windows := range saved.Windows {
		if windows[len(windows)-1].Open {
			t.Fatal("failed pause lost on retry")
		}
	}
}

func TestStableCaptureSettingsScaleWithMappingCount(t *testing.T) {
	measure := func(n int) float64 {
		d := scopeReadFixture(t, n)
		d.config.Registry = agent.NewRegistry(claudecode.New())
		return testing.AllocsPerRun(8, func() {
			allowed, settings, _ := d.allowedCapture()
			if len(allowed) != n || len(settings) != n {
				t.Fatalf("incomplete mappings: %d/%d", len(allowed), len(settings))
			}
		})
	}
	small, large := measure(16), measure(64)
	if large > small*6 {
		t.Fatalf("unchanged relationships rebuilt every tick: %.0f allocations for 16, %.0f for 64", small, large)
	}
}

func TestCaptureSettingsReflectCurrentGrantsAndExclusions(t *testing.T) {
	d := scopeReadFixture(t, 2)
	d.config.Registry = agent.NewRegistry(claudecode.New())
	layout := d.config.Layout
	_, previous, _ := d.allowedCapture()
	cached, err := policy.Load(layout.Policy())
	if err != nil {
		t.Fatal(err)
	}
	outer := cached.Policy.Mappings[0].RootPath
	cached.Policy.Mappings[1].RootPath = filepath.Join(outer, "subdir")
	cached.Policy.Mappings[1].Enabled = false
	cached.Policy.Installation.ExcludeGlobs = []string{"*.private"}
	cached.Policy.RichCapture = offerFor(map[string]time.Time{"0": now})
	if err := policy.Save(layout.Policy(), cached); err != nil {
		t.Fatal(err)
	}
	if err := store.WriteJSON(layout.Preferences(), state.Preferences{IgnoredPaths: []string{outer}}); err != nil {
		t.Fatal(err)
	}
	allowed, settings, _ := d.allowedCapture()
	current := settings["0"]
	if len(allowed) != 1 || !current.rich() || len(current.Mappings) != 2 || current.Mappings[1].Enabled ||
		len(current.IgnoredPaths) != 1 || len(current.ExcludeGlobs) != 1 || len(previous["0"].Mappings) != 1 {
		t.Fatal("mapping relationship or privacy settings did not reflect the update independently")
	}
	cached.Policy.RichCapture = policy.RichCapture{}
	if err := policy.Save(layout.Policy(), cached); err != nil {
		t.Fatal(err)
	}
	_, settings, _ = d.allowedCapture()
	if settings["0"].rich() {
		t.Fatal("grant carried across a withdrawal")
	}
	if err := store.WriteJSON(layout.Admission(), state.Admission{InstallationID: "device", Unauthorized: true}); err != nil {
		t.Fatal(err)
	}
	if allowed, _, _ := d.allowedCapture(); len(allowed) != 0 {
		t.Fatal("revoked device remained allowed")
	}
}

func TestDiscoveryResolvesASharedDirectoryOncePerPass(t *testing.T) {
	measure := func(n int) float64 {
		d := scopeReadFixture(t, 1)
		adapter := claudecode.New()
		found := make([]discoveredSession, n)
		for i := range found {
			id := fmt.Sprint(i)
			found[i] = discoveredSession{adapter: adapter, ref: agent.ContentFileRef{NativeSessionID: id, Path: filepath.Join(d.config.Layout.Root, id+".jsonl")}}
		}
		d.discovered = &found
		d.discoverContent(now)
		return testing.AllocsPerRun(5, func() {
			d.discoverContent(now)
			if len(d.sources.Sources) != n {
				t.Fatal("missing discovered session")
			}
		})
	}
	small, large := measure(1), measure(128)
	if large > small+128*6 {
		t.Fatalf("repeated directory walks: %.0f allocations for 1 session, %.0f for 128", small, large)
	}
}

func TestHeartbeatChecksSkipQueueHistoryUntilReportIsDue(t *testing.T) {
	f := newFixture(t)
	measure := func(count int) float64 {
		history := make([]string, count)
		for i := range history {
			history[i] = fmt.Sprintf("%032x", i)
		}
		if err := store.WriteJSON(f.layout.Ledger(), map[string]any{"version": 1, "recent_settled": history}); err != nil {
			t.Fatal(err)
		}
		return testing.AllocsPerRun(4, func() {
			f.daemon.heartbeat.checkedAt = time.Time{}
			f.daemon.sendHeartbeat(context.Background())
		})
	}
	empty, large := measure(0), measure(4096)
	if large > empty+100 {
		t.Fatalf("unchanged heartbeat loaded settled IDs: %.0f allocations with empty queue, %.0f with recent history", empty, large)
	}
}

func TestDiscoveryDoesNotReusePathsAcrossRapidPause(t *testing.T) {
	f := codexContentFixture(t, "standard")
	d := f.daemon
	hooklessDesktopRollout(t, f, codexDesktopThread, "", f.repo, f.since(t, time.Second))
	d.discovered = nil
	if found := d.discoverSessions(); len(found) != 1 {
		t.Fatal("expected initial discovery before pause")
	}
	f.setPaused(t, true)
	*f.clock = f.clock.Add(time.Second)
	f.setPreferences(t, state.Preferences{ResumedAt: *f.clock})
	if found := d.discoverSessions(); len(found) != 0 {
		t.Fatal("reused paths discovered before the pause")
	}
	d.discovered = nil
	if found := d.discoverSessions(); len(found) != 1 {
		t.Fatal("fresh discovery did not resume")
	}
}
