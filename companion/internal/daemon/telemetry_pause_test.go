// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package daemon

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/Valaris-Studio/backplane/companion/internal/agent/codex"
	"github.com/Valaris-Studio/backplane/companion/internal/collector"
	"github.com/Valaris-Studio/backplane/companion/internal/otlpgate"
	"github.com/Valaris-Studio/backplane/companion/internal/state"
	"github.com/Valaris-Studio/backplane/companion/internal/store"
)

type telemetrySink struct{ delivered int }

func (s *telemetrySink) Forward(context.Context, otlpgate.Signal, []byte) error {
	s.delivered++
	return nil
}

func postTelemetry(t *testing.T, g *otlpgate.Gate, id string, at time.Time) {
	t.Helper()
	attrs := ""
	if id != "" {
		attrs = fmt.Sprintf(`,"attributes":[{"key":"conversation.id","value":{"stringValue":"%s"}}]`, id)
	}
	body := fmt.Sprintf(`{"resourceLogs":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"codex_exec"}}]},"scopeLogs":[{"logRecords":[{"timeUnixNano":"%d","body":{"stringValue":"codex.conversation_starts"}%s}]}]}]}`, at.UnixNano(), attrs)
	request := httptest.NewRequest(http.MethodPost, "/v1/logs", strings.NewReader(body))
	request.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	g.ServeHTTP(w, request)
	if w.Code != http.StatusOK {
		t.Fatal(w.Code)
	}
}

func TestPauseDiscardsTelemetryBeforeScopeResolution(t *testing.T) {
	for _, remote := range []bool{false, true} {
		t.Run(fmt.Sprintf("server=%t", remote), func(t *testing.T) {
			f := codexFixture(t)
			sink := &telemetrySink{}
			g := otlpgate.New(otlpgate.Config{Resolver: f.daemon, Forwarder: sink, Harness: codex.HarnessForService, Now: f.daemon.config.Now})
			ctx := context.Background()
			pause := func(v bool) {
				if !remote {
					f.setPaused(t, v)
					return
				}
				f.server.Lock()
				f.server.Policy.Installation.Paused = v
				f.server.Unlock()
				f.daemon.refreshPolicy(ctx)
			}
			f.thread(t, "known", f.repo)
			postTelemetry(t, g, "known", *f.clock)
			postTelemetry(t, g, "unknown", *f.clock)
			if sink.delivered != 1 || g.Stats().Held != 1 {
				t.Fatal("expected active capture and pending first hook")
			}
			pause(true)
			g.Release(ctx)
			if g.Stats().Held != 0 {
				t.Error("retained records survived pause")
			}
			if f.daemon.Resolve(ctx, "known", "codex_cli").Verdict != otlpgate.Drop {
				t.Error("cached permission survived pause")
			}
			for _, id := range []string{"known", "late", ""} {
				postTelemetry(t, g, id, *f.clock)
			}
			if g.Stats().Held != 0 || sink.delivered != 1 {
				t.Errorf("paused deliveries or retention: %+v", g.Stats())
			}
			*f.clock = f.clock.Add(time.Second)
			pause(false)
			f.thread(t, "unknown", f.repo)
			f.thread(t, "late", f.repo)
			g.Release(ctx)
			if sink.delivered != 1 {
				t.Error("released excluded telemetry on resume")
			}
			postTelemetry(t, g, "known", f.clock.Add(time.Millisecond))
			if sink.delivered != 2 {
				t.Fatal("lost the first authorized request after resume")
			}
		})
	}
}

func TestPauseBetweenTicksRejectsDelayedTelemetryAndSplitsWindows(t *testing.T) {
	f := codexFixture(t)
	ctx := context.Background()
	f.thread(t, "known", f.repo)
	f.tick(t)
	before := *f.clock
	cut := before.Add(300 * time.Millisecond)
	if err := store.WriteJSON(f.layout.Preferences(), map[string]any{"paused": false, "resumed_at": cut}); err != nil {
		t.Fatal(err)
	}
	*f.clock = before.Add(time.Second)
	f.tick(t)
	if allowed := f.daemon.captureAllowedAt("codex_cli", "m1", f.repo); allowed(before.Add(200 * time.Millisecond)) {
		t.Error("a pause shorter than the poll merged two capture windows")
	}
	sink := &telemetrySink{}
	g := otlpgate.New(otlpgate.Config{Resolver: f.daemon, Forwarder: sink, Harness: codex.HarnessForService, Now: f.daemon.config.Now})
	postTelemetry(t, g, "known", before.Add(100*time.Millisecond))
	if sink.delivered != 0 {
		t.Error("accepted delayed log from the paused interval")
	}
	f.appendRuntime(t, runtimeEvent("known", "codex_cli", "prompt.submitted")+"\n")
	if err := f.daemon.drainOTel(ctx); err != nil {
		t.Fatal(err)
	}
	if pending, err := f.daemon.queue.Queued(); err != nil || len(pending) != 0 {
		t.Fatalf("normalized event crossed pause: %v, %v", pending, err)
	}
	postTelemetry(t, g, "known", *f.clock)
	if sink.delivered != 1 {
		t.Fatal("lost timely telemetry")
	}
}

func TestTelemetryReadsAnUnchangedThreadTableOncePerPass(t *testing.T) {
	measure := func(n int) float64 {
		f := codexFixture(t)
		table := state.Threads{Threads: map[string]state.Thread{}}
		for i := range n {
			table.Threads[fmt.Sprint(i)] = state.Thread{Agent: "codex_cli", Cwd: f.repo, SeenAt: now}
		}
		if err := store.WriteJSON(f.layout.Threads(), table); err != nil {
			t.Fatal(err)
		}
		event := []byte(runtimeEvent("missing", "codex_cli", "session.started"))
		return testing.AllocsPerRun(5, func() {
			if err := f.daemon.processOTelEvent(context.Background(), event, collector.Position{}); err != nil {
				t.Fatal(err)
			}
		})
	}
	if small, large := measure(1), measure(512); large > small+30 {
		t.Fatalf("per-record allocations depend on thread count: %.0f -> %.0f", small, large)
	}
}

func TestTelemetryResumeSurvivesRemoteRefreshAndRestart(t *testing.T) {
	f := codexFixture(t)
	stamp := *f.clock
	f.thread(t, "known", f.repo)
	for _, pause := range []bool{true, false, false} {
		*f.clock = f.clock.Add(time.Second)
		f.server.Lock()
		f.server.Policy.Installation.Paused = pause
		f.server.Unlock()
		f.daemon.refreshPolicy(context.Background())
	}
	restarted := New(f.daemon.config)
	sink := &telemetrySink{}
	g := otlpgate.New(otlpgate.Config{Resolver: restarted, Forwarder: sink, Harness: codex.HarnessForService, Now: restarted.config.Now})
	postTelemetry(t, g, "known", stamp.Add(1500*time.Millisecond))
	if sink.delivered != 0 {
		t.Fatal("late event admitted after remote pause and restart")
	}
	postTelemetry(t, g, "known", stamp.Add(2500*time.Millisecond))
	if sink.delivered != 1 {
		t.Fatal("refresh moved the cutoff")
	}
}
