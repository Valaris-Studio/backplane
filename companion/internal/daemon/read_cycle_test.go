// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package daemon

import (
	"context"
	"fmt"
	"os"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Valaris-Studio/backplane/companion/internal/agent"
	"github.com/Valaris-Studio/backplane/companion/internal/agent/claudecode"
	"github.com/Valaris-Studio/backplane/companion/internal/state"
	"github.com/Valaris-Studio/backplane/companion/internal/store"
)

type discoveryProbe struct {
	claudecode.ClaudeCode
	calls      atomic.Int32
	knownPolls atomic.Int32
}

func (p *discoveryProbe) DiscoverContent(agent.Env, int) []agent.ContentFileRef {
	p.calls.Add(1)
	return nil
}

// The known thread exercises the historical poll even while discovery
// of new files is suspended. Its adapter uses the hook ingress.
func (p *discoveryProbe) Ingress() agent.Ingress {
	p.knownPolls.Add(1)
	return p.ClaudeCode.Ingress()
}

func (p *discoveryProbe) addKnownThread(t *testing.T, f *fixture) {
	t.Helper()
	thread := state.Thread{Agent: p.ID(), SeenAt: now, FirstSeen: now, Transcript: "known"}
	if err := store.WriteJSON(f.layout.Threads(), state.Threads{Threads: map[string]state.Thread{"known": thread}}); err != nil {
		t.Fatal(err)
	}
}

func TestRunningLoopDoesNotRescanTranscriptsForEachUploadWake(t *testing.T) {
	f := newFixture(t)
	probe := &discoveryProbe{}
	f.daemon.config.Registry = agent.NewRegistry(probe)
	f.daemon.config.AgentEnv = agent.Env{Home: f.home}
	f.daemon.nextReconcile = now.Add(time.Hour)
	var clock atomic.Int64
	clock.Store(now.UnixNano())
	f.daemon.config.Now = func() time.Time { return time.Unix(0, clock.Load()) }
	signal := NewFlushSignal()
	f.daemon.config.Flush = signal
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- f.daemon.RunLocked(ctx) }()
	t.Cleanup(func() { cancel(); <-done })
	wait := func(condition func() bool) {
		t.Helper()
		deadline := time.Now().Add(3 * time.Second)
		for !condition() && time.Now().Before(deadline) {
			time.Sleep(5 * time.Millisecond)
		}
		if !condition() {
			t.Fatal("daemon did not make progress")
		}
	}
	wait(func() bool { return probe.calls.Load() > 0 })
	before := f.batchCount()
	f.hook(t, f.repo, "SessionStart", "")
	signal.Request()
	wait(func() bool { return f.batchCount() > before })
	if got := probe.calls.Load(); got != 1 {
		t.Fatalf("upload wake rescanned unchanged transcripts: %d passes", got)
	}
	clock.Store(now.Add(5 * time.Second).UnixNano())
	signal.Request()
	wait(func() bool { return probe.calls.Load() == 2 })
}

func TestCaptureHistoryLargerThanGenericStateLimitSurvivesRestart(t *testing.T) {
	d := scopeReadFixture(t, 1)
	history := captureWindows{Windows: map[string][]captureWindow{}}
	var mappings []mappingSnapshot
	for i := range 96 {
		mappings = append(mappings, mappingSnapshot{ID: fmt.Sprint(i), RootPath: fmt.Sprintf("/home/developer/projects/project-%03d", i), Enabled: true})
	}
	for range 256 {
		history.Windows["codex_cli\x00m1"] = append(history.Windows["codex_cli\x00m1"], captureWindow{From: now, LastSeen: now, Mappings: mappings, Generation: &captureGeneration{ID: "retained"}})
	}
	if err := store.WriteJSON(d.config.Layout.CaptureWindows(), history); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(d.config.Layout.CaptureWindows())
	if err != nil || info.Size() <= 1<<20 {
		t.Fatal("fixture must exceed generic state limit")
	}
	loaded := d.loadCaptureWindows()
	got := loaded.Windows["codex_cli\x00m1"]
	if len(got) != 256 || got[255].Generation.ID != "retained" || len(got[255].Mappings) != 96 {
		t.Fatal("restart discarded valid capture history")
	}
}

func TestPausedLoopSpacesHistoricalReadsAndResumesImmediately(t *testing.T) {
	f := newFixture(t)
	probe := &discoveryProbe{}
	probe.addKnownThread(t, f)
	f.daemon.config.Registry = agent.NewRegistry(probe)
	f.daemon.config.AgentEnv = agent.Env{Home: f.home}
	f.daemon.nextReconcile = now.Add(time.Hour)
	var clock atomic.Int64
	clock.Store(now.UnixNano())
	f.daemon.config.Now = func() time.Time { return time.Unix(0, clock.Load()) }
	signal := NewFlushSignal()
	f.daemon.config.Flush = signal
	if err := store.WriteJSON(f.layout.Preferences(), state.Preferences{Paused: true}); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- f.daemon.RunLocked(ctx) }()
	t.Cleanup(func() { cancel(); <-done })
	wait := func(count int32) {
		t.Helper()
		deadline := time.Now().Add(3 * time.Second)
		for probe.knownPolls.Load() < count && time.Now().Before(deadline) {
			time.Sleep(5 * time.Millisecond)
		}
		if got := probe.knownPolls.Load(); got != count {
			t.Fatalf("want %d known transcript polls, got %d", count, got)
		}
	}
	wait(1)
	clock.Store(now.Add(6 * time.Second).UnixNano())
	signal.Request()
	time.Sleep(150 * time.Millisecond)
	if got := probe.knownPolls.Load(); got != 1 {
		t.Fatalf("paused history scanned again after six seconds: %d passes", got)
	}
	clock.Store(now.Add(30 * time.Second).UnixNano())
	signal.Request()
	wait(2)
	if probe.calls.Load() != 0 {
		t.Fatal("searched for new paths during pause")
	}
	if err := store.WriteJSON(f.layout.Preferences(), state.Preferences{}); err != nil {
		t.Fatal(err)
	}
	signal.Request()
	wait(3)
	if probe.calls.Load() != 1 {
		t.Fatal("resume must discover new paths immediately")
	}
}
