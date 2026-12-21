// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package otlpgate

import (
	"context"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/Valaris-Studio/backplane/companion/internal/beacon"

	"go.opentelemetry.io/collector/pdata/plog/plogotlp"
	"go.opentelemetry.io/collector/pdata/ptrace/ptraceotlp"
)

func sendBatch(t testing.TB, g *Gate, signal Signal, raw string, protobuf bool) {
	t.Helper()
	contentType := "application/json"
	if protobuf {
		contentType = "application/x-protobuf"
		var req interface {
			UnmarshalJSON([]byte) error
			MarshalProto() ([]byte, error)
		}
		if signal == Logs {
			req = plogotlp.NewExportRequest()
		} else {
			req = ptraceotlp.NewExportRequest()
		}
		if err := req.UnmarshalJSON([]byte(raw)); err != nil {
			t.Fatal(err)
		}
		body, err := req.MarshalProto()
		if err != nil {
			t.Fatal(err)
		}
		raw = string(body)
	}
	r := httptest.NewRequest("POST", "/v1/"+string(signal), strings.NewReader(raw))
	r.Header.Set("Content-Type", contentType)
	w := httptest.NewRecorder()
	g.ServeHTTP(w, r)
	if w.Code != 200 {
		t.Fatalf("OTLP response %d", w.Code)
	}
}

func codexBatch(signal Signal, records ...string) string {
	kind, field := "Logs", "logRecords"
	if signal == Traces {
		kind, field = "Spans", "spans"
	}
	return fmt.Sprintf(`{"resource%s":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"codex-app-server"}}]},"scope%s":[{"%s":[%s]}]}]}`, kind, kind, field, strings.Join(records, ","))
}

const pendingPrompt = `{"attributes":[{"key":"conversation.id","value":{"stringValue":"late"}},{"key":"event.name","value":{"stringValue":"codex.user_prompt"}}],"body":{"stringValue":"authorized after hook"}}`
const orphanTrace = `"traceId":"5bf92f3577b34da6a3ce929d0e0e4737"`
const orphanUsage = `{` + orphanTrace + `,"name":"turn","attributes":[{"key":"codex.turn.token_usage.input_tokens","value":{"intValue":"27"}}]}`

func TestLateHookSurvivesUnattributableTraffic(t *testing.T) {
	for _, signal := range []Signal{Logs, Traces} {
		t.Run(string(signal), func(t *testing.T) {
			f := newFixture(t)
			sendBatch(t, f.gate, Logs, codexBatch(Logs, pendingPrompt), false)
			noise := make([]string, maxHeldItems+1)
			for i := range noise {
				noise[i] = `{}`
			}
			sendBatch(t, f.gate, signal, codexBatch(signal, noise...), true)
			f.resolver.set("late", forward)
			f.gate.Release(context.Background())
			if !strings.Contains(f.forwarder.all(Logs), "authorized after hook") || f.gate.Stats().Held != 0 || f.gate.Stats().Evicted != 0 {
				t.Fatalf("late prompt displaced by unresolvable traffic: %+v", f.gate.Stats())
			}
		})
	}
}

func TestKnownThreadSurvivesUnlinkedTracePressure(t *testing.T) {
	f := newFixture(t)
	f.gate.maxHeldItems = 2
	sendBatch(t, f.gate, Logs, codexBatch(Logs, pendingPrompt), false)
	sendBatch(t, f.gate, Traces, codexBatch(Traces, orphanUsage, orphanUsage), false)
	f.resolver.set("late", forward)
	f.gate.Release(context.Background())
	s := f.gate.Stats()
	if !strings.Contains(f.forwarder.all(Logs), "authorized after hook") || s.Evicted != 1 || s.Held != 1 {
		t.Fatalf("lost identified prompt before its hook: %+v", s)
	}
	f.resolver.set("thread-root", forward)
	f.post(t, "/v1/traces", "codex-traces-late.json", "application/json")
	f.gate.Release(context.Background())
	if !strings.Contains(f.forwarder.all(Traces), "codex.turn.token_usage.input_tokens") || f.gate.Stats().Held != 0 {
		t.Fatal("trace did not resolve")
	}
}

func TestPrefilterMatchesReviewedBeaconVersion(t *testing.T) {
	// These early discards mirror ShouldDropLog and ShouldDropSpan in the
	// pinned exporter. Recheck both before accepting another version.
	if beacon.Commit != "b17031414618cf86f7aad2b485935e548e8a8e63" {
		t.Fatal("review the OTLP prefilter against the new beaconjson exporter")
	}
}

func beaconFixture(t *testing.T) *fixture {
	f := newFixture(t)
	f.gate.config.FilterBeaconNoise = true
	return f
}

func TestCollectorNoiseCannotDisplaceALatePrompt(t *testing.T) {
	for _, protobuf := range []bool{false, true} {
		f := beaconFixture(t)
		f.gate.maxHeldItems = 1
		sendBatch(t, f.gate, Logs, codexBatch(Logs, pendingPrompt), protobuf)
		sendBatch(t, f.gate, Traces, codexBatch(Traces, `{"name":"handle_responses",`+orphanTrace+`,"attributes":[{"key":"thread.id","value":{"stringValue":"other"}}]}`), protobuf)
		sendBatch(t, f.gate, Logs, codexBatch(Logs, strings.NewReplacer("late", "other", "codex.user_prompt", "codex.sse_event").Replace(pendingPrompt)), protobuf)
		f.resolver.set("late", forward)
		f.gate.Release(context.Background())
		if s := f.gate.Stats(); s.Evicted != 0 || s.Held != 0 || s.Forwarded != 1 || !strings.Contains(f.forwarder.all(Logs), "authorized after hook") {
			t.Fatalf("pending prompt lost to records ignored by the collector: %+v", s)
		}
	}
}

func TestFilteredSpanStillLinksUsage(t *testing.T) {
	f := beaconFixture(t)
	f.resolver.set("thread-root", forward)
	sendBatch(t, f.gate, Traces, codexBatch(Traces, orphanUsage), false)
	f.post(t, "/v1/traces", "codex-traces-late.json", "application/json")
	f.gate.Release(context.Background())
	body := f.forwarder.all(Traces)
	if s := f.gate.Stats(); s.Forwarded != 1 || s.Held != 0 || !strings.Contains(body, "thread-root") || !strings.Contains(body, "input_tokens") {
		t.Fatalf("expected only attributed turn usage: %+v", s)
	}
}

func TestBeaconKeepsSupportedLogsUsageAndAmbiguousSources(t *testing.T) {
	f := beaconFixture(t)
	f.resolver.set("late", forward)
	for _, event := range []string{"codex.conversation_starts", "codex.user_prompt", "codex.tool_decision", "codex.tool_result", "future.event"} {
		sendBatch(t, f.gate, Logs, codexBatch(Logs, strings.ReplaceAll(pendingPrompt, "codex.user_prompt", event)), false)
	}
	span := `{"name":"turn","attributes":[{"key":"thread.id","value":{"stringValue":"late"}}]}`
	for _, usage := range []string{"input_tokens", "cached_input_tokens", "cache_write_input_tokens", "output_tokens", "reasoning_output_tokens", "total_tokens"} {
		attr := `{"key":"codex.turn.token_usage.` + usage + `","value":{"intValue":"0"}}`
		sendBatch(t, f.gate, Traces, codexBatch(Traces, strings.Replace(span, `[{`, `[`+attr+`,{`, 1)), true)
	}
	for _, over := range []string{"beacon.harness.name", "harness.name", "service.name", "codex.turn.token_usage.input_tokens"} {
		raw := strings.Replace(codexBatch(Traces, span), `"attributes":[`, `"attributes":[{"key":"`+over+`","value":{"stringValue":"other"}},`, 1)
		if over == "service.name" {
			raw = strings.ReplaceAll(codexBatch(Traces, span), "codex-app-server", "other")
		}
		sendBatch(t, f.gate, Traces, raw, false)
	}
	if s := f.gate.Stats(); s.Forwarded != 15 {
		t.Fatalf("filtered potentially useful signals: %+v", s)
	}
}

func TestNoTraceAssociationFromBeforeResume(t *testing.T) {
	f := beaconFixture(t)
	f.resolver.set("thread-root", forward)
	f.gate.config.Resolver = &pauseResolver{fakeResolver: f.resolver, resumed: f.now.Add(time.Hour)}
	f.post(t, "/v1/traces", "codex-traces-late.json", "application/json")
	if len(f.gate.traceThreads) != 0 {
		t.Fatal("learned link from a span before resume")
	}
}

func TestLinkedUsageSurvivesOverflowBeforeRelease(t *testing.T) {
	f := beaconFixture(t)
	f.gate.maxHeldItems = 1
	sendBatch(t, f.gate, Traces, codexBatch(Traces, orphanUsage), true)
	f.post(t, "/v1/traces", "codex-traces-late.json", "application/json")
	sendBatch(t, f.gate, Traces, codexBatch(Traces, strings.Replace(orphanUsage, "5bf92", "6bf92", 1)), false)
	f.resolver.set("thread-root", forward)
	f.gate.Release(context.Background())
	if s := f.gate.Stats(); s.Forwarded != 1 || s.Evicted != 1 || s.EvictedWithThread != 0 || !strings.Contains(f.forwarder.all(Traces), "thread-root") {
		t.Fatalf("lost usage after trace was linked: %+v", s)
	}
}

func TestGatePressureCountersSeparateUnattributableAndIdentified(t *testing.T) {
	f := beaconFixture(t)
	f.gate.maxHeldItems = 2
	sendBatch(t, f.gate, Logs, codexBatch(Logs, `{}`, pendingPrompt, pendingPrompt, pendingPrompt), true)
	sendBatch(t, f.gate, Traces, codexBatch(Traces, `{"name":"internal"}`, orphanUsage), true)
	if s := f.gate.Stats(); s.Held != 2 || s.Unattributable != 1 || s.Filtered != 1 || s.Evicted != 2 || s.EvictedWithThread != 1 {
		t.Fatalf("pressure attribution: %+v", s)
	}
	f.now = f.now.Add(HoldTTL)
	f.gate.Release(context.Background())
	if s := f.gate.Stats(); s.Expired != 2 || s.ExpiredWithThread != 2 || s.Held != 0 {
		t.Fatalf("expiry attribution: %+v", s)
	}
	sendBatch(t, f.gate, Traces, codexBatch(Traces, orphanUsage), false)
	f.now = f.now.Add(HoldTTL)
	f.gate.Release(context.Background())
	if s := f.gate.Stats(); s.Expired != 3 || s.ExpiredWithThread != 2 || s.Held != 0 {
		t.Fatalf("unlinked expiry: %+v", s)
	}
}

func TestUnlinkedTraceCannotCrossPause(t *testing.T) {
	f := beaconFixture(t)
	r := &pauseResolver{fakeResolver: f.resolver}
	f.gate.config.Resolver = r
	sendBatch(t, f.gate, Traces, codexBatch(Traces, orphanUsage), true)
	r.paused = true
	f.gate.Release(context.Background())
	if f.gate.Stats().Held != 0 || f.gate.heldBytes != 0 {
		t.Fatal("pause retained a pending trace")
	}
	r.paused = false
	f.resolver.set("thread-root", forward)
	f.post(t, "/v1/traces", "codex-traces-late.json", "application/json")
	f.gate.Release(context.Background())
	if f.gate.Stats().Forwarded != 0 {
		t.Fatal("previous capture crossed the pause")
	}
}

func TestOlderTraceNeverDisplacesANewerIdentifiedPrompt(t *testing.T) {
	for _, age := range []time.Duration{time.Second, HoldTTL} {
		t.Run(age.String(), func(t *testing.T) {
			f := beaconFixture(t)
			f.gate.maxHeldItems = 1
			sendBatch(t, f.gate, Traces, codexBatch(Traces, orphanUsage), false)
			f.now = f.now.Add(age)
			f.post(t, "/v1/traces", "codex-traces-late.json", "application/json")
			sendBatch(t, f.gate, Logs, codexBatch(Logs, pendingPrompt), true)
			f.resolver.set("late", forward)
			f.gate.Release(context.Background())
			s := f.gate.Stats()
			if !strings.Contains(f.forwarder.all(Logs), "authorized after hook") || s.Held != 0 || s.Forwarded != 1 {
				t.Fatalf("older trace displaced the fresh prompt: %+v", s)
			}
			if age >= HoldTTL && (s.Expired != 1 || s.Evicted != 0) || age < HoldTTL && (s.EvictedWithThread != 1 || s.Expired != 0) {
				t.Fatalf("expiry/eviction attribution: %+v", s)
			}
		})
	}
}

func TestExpiredThreadCannotDisplaceAFreshTrace(t *testing.T) {
	f := beaconFixture(t)
	f.gate.maxHeldItems = 1
	sendBatch(t, f.gate, Logs, codexBatch(Logs, pendingPrompt), true)
	f.now = f.now.Add(HoldTTL)
	sendBatch(t, f.gate, Traces, codexBatch(Traces, orphanUsage), false)
	f.post(t, "/v1/traces", "codex-traces-late.json", "application/json")
	f.resolver.set("thread-root", forward)
	f.gate.Release(context.Background())
	if s := f.gate.Stats(); s.ExpiredWithThread != 1 || s.Evicted != 0 || s.Forwarded != 1 || s.Held != 0 {
		t.Fatalf("expired thread displaced usage: %+v", s)
	}
}
