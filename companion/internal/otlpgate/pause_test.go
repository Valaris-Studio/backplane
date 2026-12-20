// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package otlpgate

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type pauseResolver struct {
	*fakeResolver
	paused        bool
	resumed       time.Time
	duringResolve func()
}

func (r *pauseResolver) TelemetryBoundary() (bool, time.Time) { return r.paused, r.resumed }
func (r *pauseResolver) Resolve(ctx context.Context, id, h string) Decision {
	if r.duringResolve != nil {
		action := r.duringResolve
		r.duringResolve = nil
		action()
	}
	return r.fakeResolver.Resolve(ctx, id, h)
}

func TestGatePausePrecedesBackpressureAndRetainedEvents(t *testing.T) {
	f := newFixture(t)
	r := &pauseResolver{fakeResolver: f.resolver, paused: true}
	f.gate.config.Resolver = r
	f.gate.config.Backpressure = func() bool { return true }
	if code := f.post(t, "/v1/logs", "codex-logs.json", "application/x-protobuf"); code != http.StatusOK {
		t.Errorf("exporter would retry paused request: %d", code)
	}
	f.gate.config.Backpressure = nil
	f.post(t, "/v1/traces", "codex-traces.json", "application/json")
	if len(r.harnesses) != 0 || f.gate.Stats().Held != 0 || len(f.gate.traceThreads) != 0 {
		t.Fatal("processed a paused request")
	}
}

func TestGatePauseDuringResolution(t *testing.T) {
	f := newFixture(t)
	f.resolver.set("thread-root", forward)
	r := &pauseResolver{fakeResolver: f.resolver}
	r.duringResolve = func() { r.paused = true }
	f.gate.config.Resolver = r
	f.post(t, "/v1/logs", "codex-logs.json", "application/json")
	if f.forwarder.all(Logs) != "" || f.gate.Stats().Held != 0 {
		t.Error("request crossed pause while resolving")
	}
}

func TestTelemetryResumeDiscardsOlderSpansAndLogs(t *testing.T) {
	f := newFixture(t)
	f.resolver.set("thread-root", forward)
	r := &pauseResolver{fakeResolver: f.resolver, resumed: f.now.Add(time.Hour)}
	f.gate.config.Resolver = r
	f.post(t, "/v1/logs", "codex-logs.json", "application/json")
	f.post(t, "/v1/traces", "codex-traces.json", "application/json")
	if f.gate.Stats().Forwarded != 0 || f.gate.Stats().Held != 0 || len(f.gate.traceThreads) > 0 {
		t.Fatal("admitted an earlier batch after resume")
	}
}

func TestHeldBoundSurvivesArrivalDuringRelease(t *testing.T) {
	f := newFixture(t)
	f.gate.maxHeldItems = 4
	r := &pauseResolver{fakeResolver: f.resolver}
	f.gate.config.Resolver = r
	f.post(t, "/v1/logs", "codex-logs.json", "application/json")
	r.duringResolve = func() { f.post(t, "/v1/logs", "codex-logs.json", "application/json") }
	f.gate.Release(context.Background())
	if s := f.gate.Stats(); s.Held != 4 || s.Evicted != 4 {
		t.Errorf("overflow: %+v", s)
	}
	n := 0
	for _, item := range f.gate.held {
		n += item.size
	}
	if f.gate.heldBytes != n {
		t.Error("concurrent additions counted twice")
	}
}

func TestGatePausedAtConcurrencyLimitDoesNotReadOrRetry(t *testing.T) {
	f := newFixture(t)
	f.gate.config.Resolver = &pauseResolver{fakeResolver: f.resolver, paused: true}
	for range cap(f.gate.inFlight) {
		f.gate.inFlight <- struct{}{}
	}
	body := strings.NewReader("excluded")
	req := httptest.NewRequest(http.MethodPost, "/v1/logs", body)
	w := httptest.NewRecorder()
	f.gate.ServeHTTP(w, req)
	if w.Code != http.StatusOK || body.Len() == 0 {
		t.Fatalf("saturated gate read or retried the body: HTTP %d, %d bytes remaining", w.Code, body.Len())
	}
}
