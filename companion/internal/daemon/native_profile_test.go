// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

//go:build linux || windows

package daemon

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Valaris-Studio/backplane/companion/internal/agent/codex"
	"github.com/Valaris-Studio/backplane/companion/internal/state"
	"github.com/Valaris-Studio/backplane/companion/internal/store"
)

func TestNativeProcessSample(t *testing.T) {
	before := nativeProcessSample(t)
	after := nativeProcessSample(t)
	if after.cpu < before.cpu || after.read < before.read || after.written < before.written || after.rss == 0 {
		t.Fatalf("invalid process counters: %+v -> %+v", before, after)
	}
	sample := profileDelta("paused", time.Second, processSample{cpu: time.Second, read: 4, written: 2}, processSample{cpu: time.Second + 25*time.Millisecond, read: 7, written: 4, rss: 2048})
	if sample.CorePercent != 2.5 || sample.ReadBytes != 3 || sample.WrittenBytes != 2 || sample.ResidentBytes != 2048 {
		t.Fatalf("wrong CPU or byte units: %+v", sample)
	}
}

func TestNativeProfileFixture(t *testing.T) {
	f := profileFixture(t, maxRolloutPolls+8)
	f.tick(t)
	if len(f.daemon.rolloutMarks) != maxRolloutPolls {
		t.Fatalf("unchanged sessions selected a cold file on the second tick: %d cursors", len(f.daemon.rolloutMarks))
	}
	checkProfileCapture(t, f, false)
	f.setPaused(t, true)
	f.tick(t)
	checkProfileCapture(t, f, true)
	f.setPaused(t, false)
	f.tick(t)
	checkProfileCapture(t, f, false)
}

type processSample struct {
	cpu                time.Duration
	read, written, rss uint64
}

type profileWindow struct {
	Phase         string  `json:"phase"`
	Seconds       float64 `json:"seconds"`
	CorePercent   float64 `json:"cpu_core_percent"`
	ReadBytes     uint64  `json:"read_bytes"`
	WrittenBytes  uint64  `json:"written_bytes"`
	ResidentBytes uint64  `json:"resident_bytes"`
}

func profileDelta(phase string, elapsed time.Duration, before, after processSample) profileWindow {
	return profileWindow{
		Phase: phase, Seconds: elapsed.Seconds(),
		CorePercent: 100 * float64(after.cpu-before.cpu) / float64(elapsed),
		ReadBytes:   after.read - before.read, WrittenBytes: after.written - before.written, ResidentBytes: after.rss,
	}
}

func profileFixture(t *testing.T, count int) *fixture {
	t.Helper()
	f := codexContentFixture(t, "standard")
	// The collector is a separate process. This observation covers only
	// the daemon loop with a local test backend and unchanged Desktop files.
	f.daemon.config.OTel = nil
	at := f.since(t, time.Second)
	threads := state.Threads{Threads: make(map[string]state.Thread, count)}
	// Distinct recency keeps the bounded poll on the same warm files.
	for i := range count {
		id := fmt.Sprintf("01a11e78-585e-7f63-af3f-%012x", i)
		path := hooklessDesktopRollout(t, f, id, "", f.repo, at)
		threads.Threads[id] = state.Thread{Agent: codex.ID, Cwd: f.repo, SessionID: id, Transcript: path, FirstSeen: at, SeenAt: at.Add(time.Duration(i) * time.Millisecond)}
	}
	if err := store.WriteJSON(f.layout.Threads(), threads); err != nil {
		t.Fatal(err)
	}
	f.since(t, 2*time.Second)
	f.tick(t)
	if f.daemon.sources == nil || len(f.daemon.sources.Sources) != count || len(f.daemon.rolloutMarks) != min(count, maxRolloutPolls) {
		t.Fatal("synthetic sessions were not read")
	}
	return f
}

func checkProfileCapture(t *testing.T, f *fixture, paused bool) {
	t.Helper()
	var saved captureWindows
	if err := store.ReadJSON(f.layout.CaptureWindows(), maxCaptureWindowBytes, &saved); err != nil {
		t.Fatal(err)
	}
	history := saved.Windows[windowKey(codex.DesktopID, richMapping)]
	if len(history) == 0 || history[len(history)-1].Open == paused {
		t.Fatalf("capture state did not match paused=%t", paused)
	}
	if f.batchCount() != 0 {
		t.Fatal("unexpected upload from unchanged synthetic files")
	}
}

// Opt in so ordinary unit tests never pay for wall-clock observation.
func TestNativeDaemonProfile(t *testing.T) {
	if os.Getenv("COMPANION_NATIVE_PROFILE") != "1" {
		t.Skip("run via the native performance check")
	}
	f := profileFixture(t, 512)
	checkProfileCapture(t, f, false)
	base, start := *f.clock, time.Now()
	var calls atomic.Uint64
	f.daemon.config.Now = func() time.Time { calls.Add(1); return base.Add(time.Since(start)) }
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- f.daemon.Run(ctx) }()
	t.Cleanup(func() {
		cancel()
		if err := <-done; err != nil {
			t.Error(err)
		}
		health, err := state.Load[state.Health](f.layout.Health())
		if err != nil || health.LastDaemonError != "" {
			t.Error("daemon recorded an error")
		}
	})
	measure := func(phase string, warmup time.Duration, paused bool) {
		t.Helper()
		time.Sleep(warmup)
		checkProfileCapture(t, f, paused)
		prev := calls.Load()
		before := nativeProcessSample(t)
		at := time.Now()
		time.Sleep(30 * time.Second)
		elapsed := time.Since(at)
		after := nativeProcessSample(t)
		if calls.Load()-prev < 25 || after.cpu < before.cpu || after.read < before.read || after.written < before.written || after.rss == 0 {
			t.Fatal("inactive daemon or invalid counters")
		}
		checkProfileCapture(t, f, paused)
		data, err := json.Marshal(profileDelta(phase, elapsed, before, after))
		if err != nil {
			t.Fatal(err)
		}
		t.Logf("native-profile %s", data)
	}
	measure("active", 10*time.Second, false)
	f.setPaused(t, true)
	measure("paused", 35*time.Second, true)
	f.setPaused(t, false)
	time.Sleep(3 * time.Second)
	checkProfileCapture(t, f, false)
}
