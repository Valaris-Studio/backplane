// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package daemon

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/Valaris-Studio/backplane/companion/internal/collector"
	"github.com/Valaris-Studio/backplane/companion/internal/otlpgate"
	"github.com/Valaris-Studio/backplane/companion/internal/policy"
	"github.com/Valaris-Studio/backplane/companion/internal/state"
	"github.com/Valaris-Studio/backplane/companion/internal/store"
)

func TestTelemetryChecksOnlyPauseSourcesWhileAlreadyPaused(t *testing.T) {
	f := codexFixture(t)
	f.setPaused(t, true)
	fullCheck := testing.AllocsPerRun(30, func() {
		if input, err := f.daemon.scopeInput(); err != nil || !input.LocalPaused {
			t.Fatalf("expected paused input, got %v", err)
		}
	})
	pauseCheck := testing.AllocsPerRun(30, func() {
		if paused, _ := f.daemon.TelemetryBoundary(); !paused {
			t.Fatal("paused request could be admitted")
		}
	})
	if pauseCheck >= fullCheck {
		t.Errorf("unchanged pause costs a full scope check: %.0f vs %.0f allocations", pauseCheck, fullCheck)
	}

	cached, err := policy.Load(f.layout.Policy())
	if err != nil {
		t.Fatal(err)
	}
	cached.ResumedAt = now.Add(time.Second)
	if err := policy.Save(f.layout.Policy(), cached); err != nil {
		t.Fatal(err)
	}
	if paused, resumed := f.daemon.TelemetryBoundary(); !paused || !resumed.Equal(cached.ResumedAt) {
		t.Fatal("local pause concealed a new remote cutoff")
	}
	cached.Policy.Installation.Paused = true
	if err := policy.Save(f.layout.Policy(), cached); err != nil {
		t.Fatal(err)
	}
	f.setPaused(t, false)
	if paused, _ := f.daemon.TelemetryBoundary(); !paused {
		t.Fatal("local resume overrode a server pause")
	}
	if err := store.WriteFileAtomic(f.layout.Admission(), []byte("broken")); err != nil {
		t.Fatal(err)
	}
	cached.Policy.Installation.Paused = false
	if err := policy.Save(f.layout.Policy(), cached); err != nil {
		t.Fatal(err)
	}
	if paused, _ := f.daemon.TelemetryBoundary(); !paused {
		t.Fatal("resume skipped an unreadable admission file")
	}
	if err := os.Remove(f.layout.Admission()); err != nil {
		t.Fatal(err)
	}
	if paused, _ := f.daemon.TelemetryBoundary(); paused {
		t.Fatal("resume not visible once admission recovered")
	}
}

func TestTelemetryLookupsReusePathsWhileVerifyingEveryFile(t *testing.T) {
	f := codexFixture(t)
	f.thread(t, "known", f.repo)
	paths := [4]string{f.layout.Policy(), f.layout.Preferences(), f.layout.Admission(), f.layout.Discovered()}
	threads := f.layout.Threads()
	stamps, err := statScopeFiles(paths)
	if err != nil {
		t.Fatal(err)
	}
	stamp, err := os.Lstat(threads)
	if err != nil {
		t.Fatal(err)
	}
	metadata := testing.AllocsPerRun(30, func() {
		files, err := statScopeFiles(paths)
		info, statErr := os.Lstat(threads)
		if err != nil || statErr != nil || !files.same(stamps) || !sameFileVersion(info, stamp) {
			t.Fatal("unexpected file change")
		}
	})
	resolve := testing.AllocsPerRun(30, func() {
		if got := f.daemon.Resolve(context.Background(), "pending", "codex_cli"); got.Verdict != otlpgate.Undecided {
			t.Fatal("unknown thread was admitted")
		}
	})
	if resolve > metadata+1 {
		t.Errorf("lookup rebuilt state paths: %.0f allocations for %.0f in metadata checks", resolve, metadata)
	}
}

func TestTelemetryRuntimeDoesNotLookUpTheSameThreadTwice(t *testing.T) {
	f := codexFixture(t)
	outside := filepath.Join(f.home, "elsewhere")
	if err := os.Mkdir(outside, 0o700); err != nil {
		t.Fatal(err)
	}
	f.thread(t, "outside", outside)
	cost := func(id string) float64 {
		line := []byte(runtimeEvent(id, "codex_cli", "session.started"))
		return testing.AllocsPerRun(30, func() {
			if err := f.daemon.processOTelEvent(context.Background(), line, collector.Position{}); err != nil {
				t.Fatal(err)
			}
		})
	}
	unknown, excluded := cost("unknown"), cost("outside")
	check := testing.AllocsPerRun(30, func() { f.daemon.TelemetryBoundary() })
	gate := testing.AllocsPerRun(30, func() {
		f.daemon.Resolve(context.Background(), "unknown", "codex_cli")
	})
	// An evicted thread stops at the first lookup. Compare against the
	// gate's metadata checks plus the same runtime event decoding below.
	f.setPaused(t, true)
	paused := cost("unknown")
	pausedCheck := testing.AllocsPerRun(30, func() { f.daemon.TelemetryBoundary() })
	if unknown > gate+paused-pausedCheck+2 {
		t.Errorf("evicted thread triggered redundant scope checks: %.0f vs %.0f allocations", unknown, gate+paused-pausedCheck)
	}
	// Both lines require a thread lookup. Resolving the known one may
	// additionally validate scope and build the decision key.
	if excluded > unknown+check+1 {
		t.Fatalf("known thread lookup costs %.0f extra allocations for %.0f in scope checks", excluded-unknown, check)
	}
}

func TestTelemetryThreadChangesInvalidateLiveDecisions(t *testing.T) {
	f := codexFixture(t)
	ctx := context.Background()
	const id = "moving-thread"
	expect := func(verdict otlpgate.Verdict) {
		t.Helper()
		if got := f.daemon.Resolve(ctx, id, "codex_cli"); got.Verdict != verdict {
			t.Fatalf("verdict=%v, want %v", got.Verdict, verdict)
		}
	}
	f.thread(t, id, f.repo)
	expect(otlpgate.Forward)
	f.thread(t, id, f.home)
	expect(otlpgate.Drop)
	f.thread(t, id, f.repo)
	expect(otlpgate.Forward)
	if err := store.WriteJSON(f.layout.Admission(), state.Admission{InstallationID: fixtureInstallation, Unauthorized: true}); err != nil {
		t.Fatal(err)
	}
	expect(otlpgate.Undecided)
}

func TestTelemetryThreadReplacementDuringReadDefersDecision(t *testing.T) {
	f := codexFixture(t)
	const id = "moving"
	f.thread(t, id, f.repo)
	cache := &f.daemon.threadCache
	if _, known, err := cache.lookup(f.layout, id, now); err != nil || !known {
		t.Fatalf("initial table: known=%t err=%v", known, err)
	}
	before, previous := cache.stamp, cache.threads

	// Simulate a hook publishing a new directory after decoding the old
	// table but before the reader verifies the file it decoded.
	f.thread(t, id, f.home)
	if table, err := cache.confirm(before, previous, now); err == nil || len(table.Threads) != 0 {
		t.Fatal("the superseded table was returned for a capture decision")
	}
	if got := f.daemon.Resolve(context.Background(), id, "codex_cli"); got.Verdict != otlpgate.Drop {
		t.Fatal("next lookup did not honor the new excluded directory")
	}
}

func TestTelemetryUnreadableThreadTableKeepsCollectorLineRetryable(t *testing.T) {
	f := codexFixture(t)
	const id = "pending"
	f.thread(t, id, f.repo)
	table, err := state.Load[state.Threads](f.layout.Threads())
	if err != nil {
		t.Fatal(err)
	}
	f.appendRuntime(t, runtimeEvent(id, "codex_cli", "session.started")+"\n")
	if err := store.WriteFileAtomic(f.layout.Threads(), []byte("broken")); err != nil {
		t.Fatal(err)
	}
	f.tick(t)
	if len(f.server.Records()) != 0 {
		t.Fatal("captured while the thread table was unreadable")
	}
	if err := store.WriteJSON(f.layout.Threads(), table); err != nil {
		t.Fatal(err)
	}
	f.tick(t)
	f.tick(t)
	if len(f.server.Records()) != 1 {
		t.Fatal("the pending line was not delivered exactly once after recovery")
	}
}
