// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package daemon

import (
	"context"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Valaris-Studio/backplane/companion/internal/agent"
	"github.com/Valaris-Studio/backplane/companion/internal/policy"
)

// The heartbeat checks the agent after the transcript pass. It gives the
// test a completion signal even for ticks that correctly skip discovery.
type scheduledDiscovery struct {
	discoveryProbe
	checked chan int32
}

func (p *scheduledDiscovery) Status(agent.Env) agent.IntegrationStatus {
	p.checked <- p.knownPolls.Load()
	return agent.IntegrationStatus{State: agent.NotInstalled}
}

func TestPausedHistoryGoesIdleUntilFallbackOrResume(t *testing.T) {
	for _, origin := range []string{"local", "server", "unfinished source"} {
		t.Run(origin, func(t *testing.T) {
			f := newFixture(t)
			setPaused := func(paused bool) {
				t.Helper()
				if origin != "server" {
					f.setPaused(t, paused)
					return
				}
				cached, err := policy.Load(f.layout.Policy())
				if err != nil {
					t.Fatal(err)
				}
				cached.Policy.Installation.Paused = paused
				if err := policy.Save(f.layout.Policy(), cached); err != nil {
					t.Fatal(err)
				}
			}
			setPaused(true)
			probe := &scheduledDiscovery{checked: make(chan int32, 8)}
			probe.addKnownThread(t, f)
			d := f.daemon
			if origin == "unfinished source" {
				d.sources = &contentSources{Sources: map[string]contentSource{"pending": {Behind: true}}}
			}
			d.config.Registry = agent.NewRegistry(probe)
			d.config.AgentEnv = agent.Env{Home: f.home}
			d.nextPolicyRefresh = now.Add(time.Hour)
			d.nextReconcile = now.Add(time.Hour)
			d.heartbeat = heartbeatState{}
			var elapsed atomic.Int64
			d.config.Now = func() time.Time { return now.Add(time.Duration(elapsed.Load())) }
			d.config.Flush = NewFlushSignal()
			ctx, cancel := context.WithCancel(context.Background())
			done := make(chan error, 1)
			go func() { done <- d.RunLocked(ctx) }()
			t.Cleanup(func() {
				cancel()
				if err := <-done; err != nil {
					t.Error(err)
				}
			})
			check := func(at time.Duration, want int32) {
				t.Helper()
				if at > 0 {
					elapsed.Store(int64(at))
					d.config.Flush.Request()
				}
				select {
				case got := <-probe.checked:
					if got != want {
						t.Fatalf("at %s: got %d known transcript polls, want %d", at, got, want)
					}
				case <-time.After(3 * time.Second):
					t.Fatalf("at %s: missing heartbeat check", at)
				}
			}
			check(0, 1)
			check(30*time.Second, 2)
			if probe.calls.Load() != 0 {
				t.Fatal("discovered new paths during pause")
			}
			if origin == "unfinished source" {
				check(time.Minute, 3)
				return
			}
			check(time.Minute, 2)
			check(5*time.Minute+30*time.Second, 3)
			setPaused(false)
			check(6*time.Minute, 4)
			if probe.calls.Load() != 1 {
				t.Fatal("resume did not discover new paths")
			}
		})
	}
}
