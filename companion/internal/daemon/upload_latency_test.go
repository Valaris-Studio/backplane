// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package daemon

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Valaris-Studio/backplane/companion/internal/agent"
	"github.com/Valaris-Studio/backplane/companion/internal/beacon"
	"github.com/Valaris-Studio/backplane/companion/internal/collector"
	"github.com/Valaris-Studio/backplane/companion/internal/state"
	"github.com/Valaris-Studio/backplane/companion/internal/store"
)

type timedNormalizer struct {
	Normalizer
	before func()
}

func (n timedNormalizer) Normalize(ctx context.Context, req beacon.Request) (beacon.Result, error) {
	n.before()
	return n.Normalizer.Normalize(ctx, req)
}

func TestUploadPassSendsPendingBeforeIngestingNewInput(t *testing.T) {
	for _, fail := range []bool{false, true} {
		t.Run(fmt.Sprintf("fail=%t", fail), func(t *testing.T) {
			f := newFixture(t)
			f.hook(t, f.repo, "SessionStart", "")
			if err := f.daemon.drainInbox(context.Background()); err != nil {
				t.Fatal(err)
			}
			if fail {
				f.failUploads()
			}
			f.hook(t, f.repo, "UserPromptSubmit", `,"prompt":"hello"`)
			f.daemon.config.Normalizer = timedNormalizer{f.normalizer, func() {
				if got := f.batchCount(); got != 1 {
					t.Errorf("before normalization: got %d attempts for pending records, want 1", got)
				}
				// Even a slow ingress outlasting the backoff must not cause a retry.
				*f.clock = f.clock.Add(time.Minute)
			}}
			f.tick(t)
			if fail {
				if f.batchCount() != 1 || f.queueCount(t) != 2 {
					t.Fatalf("failed upload retried or lost: attempts=%d pending=%d", f.batchCount(), f.queueCount(t))
				}
			} else if got := f.server.Records(); len(got) != 2 || got[0]["capture_id"] == got[1]["capture_id"] || f.queueCount(t) != 0 {
				t.Fatalf("want two distinct settled records: sent=%d pending=%d", len(got), f.queueCount(t))
			}
		})
	}
}

type uploadDiscoveryProbe struct {
	discoveryProbe
	before func()
}

func (p *uploadDiscoveryProbe) DiscoverContent(agent.Env, int) []agent.ContentFileRef {
	p.before()
	return nil
}

func TestUploadPassSendsNewInputBeforeHistoricalScan(t *testing.T) {
	f := newFixture(t)
	f.hook(t, f.repo, "SessionStart", "")
	atDiscovery := -1
	f.daemon.config.Registry = agent.NewRegistry(&uploadDiscoveryProbe{before: func() {
		atDiscovery = f.batchCount()
	}})
	f.daemon.config.AgentEnv = agent.Env{Home: f.home}
	f.daemon.nextReconcile = now.Add(time.Hour)
	f.tick(t)
	if atDiscovery != 1 {
		t.Fatalf("attempts before history scan=%d, want 1", atDiscovery)
	}
}

func TestUploadPassPolicyRevocationBeatsPendingFlush(t *testing.T) {
	f := newFixture(t)
	signal := f.backingOff(t)
	prior := len(f.server.Requests())
	f.server.RevokeAll()
	*f.clock = f.clock.Add(PolicyInterval)
	signal.Request()
	f.tickRevoked(t)
	for _, req := range f.server.Requests()[prior:] {
		if req.Path == "/api/companion/ingest" {
			t.Fatal("attempted upload despite a revoked device")
		}
	}
	if signal.take() || f.queueCount(t) != 1 {
		t.Fatal("revocation must spend the flush and preserve pending records")
	}
}

func TestUploadPassRechecksRevocationBetweenBatches(t *testing.T) {
	f := newFixture(t)
	f.hook(t, f.repo, "SessionStart", "")
	f.hook(t, f.repo, "UserPromptSubmit", `,"prompt":"example"`)
	f.server.Lock()
	f.server.Respond = func(ids []string) (int, any) {
		if err := store.WriteJSON(f.layout.Admission(), state.Admission{Unauthorized: true, InstallationID: fixtureInstallation}); err != nil {
			t.Error(err)
		}
		return 200, map[string]any{"acknowledged": ids[:1], "rejected": []any{}}
	}
	f.server.Unlock()
	f.tick(t)
	if f.batchCount() != 1 || f.queueCount(t) != 1 {
		t.Fatalf("revoked while settling a partial ack: attempts=%d pending=%d", f.batchCount(), f.queueCount(t))
	}
}

func TestUploadPassChecksRevocationBeforeRetryingContent(t *testing.T) {
	f := newRichFixture(t)
	f.richHook(t, session, f.repo)
	f.appendLines(t, session, replyLine("e1", f.stamp(), strings.Repeat("x", 40<<10)))
	const chunk = "/api/companion/contents/00000000-0000-4000-8000-000000000001/chunks/0"
	f.server.Lock()
	f.server.Status[chunk] = 503
	f.server.Unlock()
	*f.clock = f.clock.Add(time.Second)
	f.tick(t)
	f.server.Lock()
	delete(f.server.Status, chunk)
	f.server.Unlock()
	prior := len(f.server.Requests())
	if stats, err := f.daemon.spool.Stats(); err != nil || stats.PendingBodies != 1 {
		t.Fatalf("setup: pending=%d err=%v", stats.PendingBodies, err)
	}
	if err := store.WriteJSON(f.layout.Admission(), state.Admission{Unauthorized: true, InstallationID: fixtureInstallation}); err != nil {
		t.Fatal(err)
	}
	*f.clock = f.clock.Add(time.Minute)
	f.tick(t)
	for _, req := range f.server.Requests()[prior:] {
		if req.Path == chunk {
			t.Fatal("retried a body upload after local revocation")
		}
	}
}

func TestUploadPassWaitsForPolicyDueDuringNormalization(t *testing.T) {
	f := newFixture(t)
	f.hook(t, f.repo, "SessionStart", "")
	f.daemon.config.Normalizer = timedNormalizer{f.normalizer, func() {
		*f.clock = f.clock.Add(PolicyInterval)
		f.server.RevokeAll()
	}}
	prior := len(f.server.Requests())
	f.tick(t)
	f.tickRevoked(t)
	for _, req := range f.server.Requests()[prior:] {
		if req.Path == "/api/companion/ingest" {
			t.Fatal("uploaded before rechecking the policy now due")
		}
	}
	if f.queueCount(t) != 1 {
		t.Fatal("pending record lost during policy refresh")
	}
}

func TestUploadPassSharesOneBatchLimit(t *testing.T) {
	f := newFixture(t)
	for range maxBatchesPerTick {
		f.hook(t, f.repo, "SessionStart", "")
	}
	if err := f.daemon.drainInbox(context.Background()); err != nil {
		t.Fatal(err)
	}
	f.hook(t, f.repo, "UserPromptSubmit", `,"prompt":"more"`)
	f.server.Lock()
	f.server.Respond = func(ids []string) (int, any) {
		return 200, map[string]any{"acknowledged": ids[:1], "rejected": []any{}}
	}
	f.server.Unlock()
	f.tick(t)
	if f.batchCount() != maxBatchesPerTick || f.queueCount(t) != 1 {
		t.Fatalf("attempts=%d pending=%d", f.batchCount(), f.queueCount(t))
	}
}

func TestUploadPassSlowInboxYieldsBetweenItems(t *testing.T) {
	f := newFixture(t)
	f.hook(t, f.repo, "SessionStart", "")
	f.hook(t, f.repo, "UserPromptSubmit", `,"prompt":"again"`)
	f.daemon.config.Normalizer = timedNormalizer{f.normalizer, func() {
		*f.clock = f.clock.Add(2 * PollInterval)
	}}
	f.tick(t)
	if f.inboxCount(t) != 1 || len(f.server.Records()) != 1 {
		t.Fatalf("want one item left for the next tick: inbox=%d sent=%d", f.inboxCount(t), len(f.server.Records()))
	}
	f.tick(t)
	if f.inboxCount(t) != 0 || len(f.server.Records()) != 2 {
		t.Fatal("second tick did not deliver the remaining hook exactly once")
	}
}

func TestUploadPassSlowTelemetryYieldsAtDurableCursor(t *testing.T) {
	f := codexFixture(t)
	f.thread(t, "thread-root", f.repo)
	first := runtimeEvent("thread-root", "codex_cli", "prompt.submitted") + "\n"
	f.appendRuntime(t, first+runtimeEvent("thread-root", "codex_cli", "turn.started")+"\n")
	clock := f.daemon.config.Now
	f.daemon.config.Now = func() time.Time {
		entries, err := os.ReadDir(f.layout.QueueDir())
		if err != nil {
			t.Fatal(err)
		}
		if len(entries) > 0 {
			return clock().Add(2 * PollInterval)
		}
		return clock()
	}
	if err := f.daemon.drainOTel(context.Background()); err != nil {
		t.Fatal(err)
	}
	f.daemon.config.Now = clock
	pos, err := state.Load[collector.Position](filepath.Join(f.layout.OTelDir(), "tail.json"))
	if err != nil || pos.Offset != int64(len(first)) || f.queueCount(t) != 1 {
		t.Fatalf("cursor=%d want=%d pending=%d err=%v", pos.Offset, len(first), f.queueCount(t), err)
	}
	f.tick(t)
	if len(f.server.Records()) != 2 || f.queueCount(t) != 0 {
		t.Fatal("second tick did not deliver each runtime line exactly once")
	}
}

func TestUploadPassIdleCostIndependentOfAckHistory(t *testing.T) {
	f := newFixture(t)
	allocs := func(count int) float64 {
		ids := make([]string, count)
		for i := range ids {
			ids[i] = fmt.Sprintf("%032x", i)
		}
		if err := store.WriteJSON(f.layout.Ledger(), map[string]any{"version": 1, "recent_settled": ids}); err != nil {
			t.Fatal(err)
		}
		return testing.AllocsPerRun(5, func() {
			if err := f.daemon.runTick(context.Background(), false); err != nil {
				t.Fatal(err)
			}
		})
	}
	small, full := allocs(1), allocs(4096)
	t.Logf("allocations per idle tick, one ack: %.0f, full history: %.0f", small, full)
	if full > small+50 {
		t.Fatal("idle tick reparsed the settled capture history")
	}
}
