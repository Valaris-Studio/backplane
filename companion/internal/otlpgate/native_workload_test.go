// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package otlpgate

import (
	"context"
	"strings"
	"testing"
)

const nativeBatchSize = 128

func nativeOTLPNoise() string {
	const sse = `{"attributes":[{"key":"event.name","value":{"stringValue":"codex.sse_event"}}]}`
	records := make([]string, nativeBatchSize)
	for i := 0; i < len(records); i += 2 {
		records[i], records[i+1] = sse, "{}"
	}
	return codexBatch(Logs, records...)
}

func nativeOTLPFixture(t testing.TB, paused bool) *fixture {
	f := beaconFixture(t)
	f.gate.config.Resolver = &pauseResolver{fakeResolver: f.resolver, paused: paused}
	sendBatch(t, f.gate, Logs, codexBatch(Logs, pendingPrompt), false)
	return f
}

func TestNativeOTLPWorkload(t *testing.T) {
	const batches = maxHeldItems/nativeBatchSize + 1
	noise := nativeOTLPNoise()
	for _, paused := range []bool{false, true} {
		f := nativeOTLPFixture(t, paused)
		for range batches {
			sendBatch(t, f.gate, Logs, noise, false)
		}
		checkNativeOTLP(t, f, paused, batches)
	}
}

func checkNativeOTLP(t testing.TB, f *fixture, paused bool, batches int) {
	t.Helper()
	want := Stats{}
	if !paused {
		half := uint64(batches) * nativeBatchSize / 2
		want = Stats{Filtered: half, Unattributable: half, Held: 1}
	}
	if got := f.gate.Stats(); got != want {
		t.Fatalf("before hook (paused=%t): got %+v, want %+v", paused, got, want)
	}
	f.gate.config.Resolver = &pauseResolver{fakeResolver: f.resolver}
	f.resolver.set("late", forward)
	f.gate.Release(context.Background())
	if !paused {
		want.Held, want.Forwarded = 0, 1
	}
	body := f.forwarder.all(Logs)
	if got := f.gate.Stats(); got != want || strings.Count(body, "authorized after hook") != int(want.Forwarded) {
		t.Fatalf("after hook (paused=%t): unexpected prompt delivery, got %+v, want %+v", paused, got, want)
	}
}

func BenchmarkNativeOTLPActive(b *testing.B) { benchmarkNativeOTLP(b, false) }

func BenchmarkNativeOTLPPaused(b *testing.B) { benchmarkNativeOTLP(b, true) }

func benchmarkNativeOTLP(b *testing.B, paused bool) {
	f := nativeOTLPFixture(b, paused)
	noise := nativeOTLPNoise()
	b.ReportAllocs()
	for b.Loop() {
		sendBatch(b, f.gate, Logs, noise, false)
	}
	b.ReportMetric(nativeBatchSize, "signals/op")
	checkNativeOTLP(b, f, paused, b.N)
}
