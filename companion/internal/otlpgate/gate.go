// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

// Package otlpgate is the companion's loopback OTLP/HTTP receiver.
//
// Threat model: any local user can POST to the loopback port, but nothing
// they send can create a scope decision (those come only from the owner's
// agent hooks), so foreign telemetry is dropped or expires. It decides
// per record, by agent thread, whether telemetry is in capture scope before
// anything is retained: in-scope records are forwarded to the normalizing
// collector, out-of-scope records are dropped, and records whose thread has
// no decision yet are held in memory only, briefly, then dropped.
package otlpgate

import (
	"cmp"
	"context"
	"errors"
	"io"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"go.opentelemetry.io/collector/pdata/pcommon"
	"go.opentelemetry.io/collector/pdata/plog"
	"go.opentelemetry.io/collector/pdata/plog/plogotlp"
	"go.opentelemetry.io/collector/pdata/ptrace"
	"go.opentelemetry.io/collector/pdata/ptrace/ptraceotlp"

	"github.com/Valaris-Studio/backplane/companion/internal/privacy"
)

// HoldTTL bounds how long telemetry may wait for its thread's scope
// decision. Codex emits conversation_starts before the first SessionStart
// hook runs, so a short hold is required; anything still undecided is dropped.
const HoldTTL = 30 * time.Second

const (
	maxRequestBytes = 16 << 20
	maxHeldItems    = 2048
	maxHeldBytes    = 16 << 20
	maxTraceThreads = 4096
	// maxInFlight bounds concurrent requests; more are refused with 503.
	maxInFlight = 4
)

type Signal string

const (
	Logs   Signal = "logs"
	Traces Signal = "traces"
)

type Verdict int

const (
	Undecided Verdict = iota
	Forward
	Drop
)

type Decision struct {
	Verdict      Verdict
	MappingID    string
	ContentLevel privacy.ContentLevel
	// Place locates the thread's project for its uploaded events.
	Place privacy.Place
}

type Resolver interface {
	Resolve(ctx context.Context, threadID, harness string) Decision
}

// Forwarder delivers OTLP/JSON to the normalizing collector.
type Forwarder interface {
	Forward(ctx context.Context, signal Signal, body []byte) error
}

type Config struct {
	// FilterBeaconNoise enables the signal contract of our pinned collector only.
	FilterBeaconNoise bool
	Resolver          Resolver
	Forwarder         Forwarder
	// Harness maps a resource's service.name to the agent harness id.
	Harness func(serviceName string) string
	Now     func() time.Time
	// Backpressure reports that normalized events are not being drained, so
	// new telemetry must be refused rather than risk losing unread events.
	Backpressure func() bool
}

type Stats struct {
	Filtered          uint64 `json:"filtered"`
	Unattributable    uint64 `json:"unattributable"`
	EvictedWithThread uint64 `json:"evicted_with_thread"`
	ExpiredWithThread uint64 `json:"expired_with_thread"`
	Forwarded         uint64 `json:"forwarded"`
	Dropped           uint64 `json:"dropped"`
	Expired           uint64 `json:"expired"`
	Evicted           uint64 `json:"evicted"`
	Refused           uint64 `json:"refused"`
	Held              int    `json:"held"`
}

type heldItem struct {
	order    uint64
	signal   Signal
	thread   string
	traceID  pcommon.TraceID
	harness  string
	logs     plog.Logs
	traces   ptrace.Traces
	size     int
	deadline time.Time
	// viaTrace marks a record whose thread was inferred from its trace id;
	// it is stamped with the thread before forwarding so the normalizer can
	// attribute it to a session.
	viaTrace bool
}

type Gate struct {
	config          Config
	period          capturePeriod
	mu              sync.Mutex
	held            []heldItem
	waitingForTrace []heldItem
	heldBytes       int
	nextOrder       uint64
	traceThreads    map[pcommon.TraceID]string
	traceOrder      []pcommon.TraceID
	stats           Stats
	maxHeldItems    int
	inFlight        chan struct{}
}

func New(config Config) *Gate {
	if config.Now == nil {
		config.Now = time.Now
	}
	return &Gate{config: config, traceThreads: map[pcommon.TraceID]string{}, maxHeldItems: maxHeldItems, inFlight: make(chan struct{}, maxInFlight)}
}

func (g *Gate) Stats() Stats {
	g.mu.Lock()
	defer g.mu.Unlock()
	stats := g.stats
	stats.Held = len(g.held) + len(g.waitingForTrace)
	return stats
}

func (g *Gate) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	var signal Signal
	switch r.URL.Path {
	case "/v1/logs":
		signal = Logs
	case "/v1/traces":
		signal = Traces
	default:
		// Metrics carry no thread identity and are never accepted.
		http.NotFound(w, r)
		return
	}
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	protobuf := strings.HasPrefix(r.Header.Get("Content-Type"), "application/x-protobuf")
	period := g.currentPeriod()
	select {
	case g.inFlight <- struct{}{}:
		defer func() { <-g.inFlight }()
	default:
		if period.paused {
			writeEmptyResponse(w, signal, protobuf)
		} else {
			g.refuse(w)
		}
		return
	}
	if period.paused {
		// A retryable refusal could replay paused data after resume.
		if _, err := io.Copy(io.Discard, http.MaxBytesReader(w, r.Body, maxRequestBytes)); err != nil {
			w.WriteHeader(http.StatusRequestEntityTooLarge)
			return
		}
		writeEmptyResponse(w, signal, protobuf)
		return
	}
	if g.config.Backpressure != nil && g.config.Backpressure() {
		g.refuse(w)
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxRequestBytes))
	if err != nil {
		w.WriteHeader(http.StatusRequestEntityTooLarge)
		return
	}
	batch, err := g.split(r.Context(), signal, body, protobuf, period)
	if errors.Is(err, errMalformed) {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	if g.currentPeriod() != period {
		writeEmptyResponse(w, signal, protobuf)
		return
	}
	if err := g.forward(r.Context(), signal, batch.forwarded); err != nil {
		if g.currentPeriod() != period {
			writeEmptyResponse(w, signal, protobuf)
			return
		}
		// Codex retries a 503; nothing from this request is held or counted.
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	g.commit(batch, period)
	writeEmptyResponse(w, signal, protobuf)
}

// refuse answers 503, which OTLP exporters treat as retryable (whether
// Codex retries is qualified in CR-9).
func (g *Gate) refuse(w http.ResponseWriter) {
	g.mu.Lock()
	g.stats.Refused++
	g.mu.Unlock()
	w.WriteHeader(http.StatusServiceUnavailable)
}

func writeEmptyResponse(w http.ResponseWriter, signal Signal, protobuf bool) {
	var body []byte
	switch {
	case signal == Logs && protobuf:
		body, _ = plogotlp.NewExportResponse().MarshalProto()
	case signal == Logs:
		body, _ = plogotlp.NewExportResponse().MarshalJSON()
	case protobuf:
		body, _ = ptraceotlp.NewExportResponse().MarshalProto()
	default:
		body, _ = ptraceotlp.NewExportResponse().MarshalJSON()
	}
	if protobuf {
		w.Header().Set("Content-Type", "application/x-protobuf")
	} else {
		w.Header().Set("Content-Type", "application/json")
	}
	w.Write(body)
}

var errMalformed = errors.New("malformed_otlp")

type splitBatch struct {
	filtered, unattributable int
	forwarded                []heldItem
	held                     []heldItem
	dropped                  int
}

// split decides every record in a request. Resolution is cached per thread
// for the request so one batch costs one decision per thread.
func (g *Gate) split(ctx context.Context, signal Signal, body []byte, protobuf bool, period capturePeriod) (splitBatch, error) {
	var batch splitBatch
	incoming, err := decode(signal, body, protobuf, period.resumedAt, g.config.FilterBeaconNoise, &batch)
	if err != nil {
		return splitBatch{}, errMalformed
	}
	if !g.learnTraceThreads(incoming.links, period) {
		return splitBatch{}, nil
	}
	decided := map[string]Decision{}
	deadline := g.config.Now().Add(HoldTTL)
	for _, item := range incoming.items {
		item.harness = g.config.Harness(item.harness)
		item.deadline = deadline
		switch decision := g.decide(ctx, &item, decided); decision.Verdict {
		case Forward:
			stampThread(item)
			scrub(item, decision.ContentLevel)
			batch.forwarded = append(batch.forwarded, item)
		case Drop:
			batch.dropped++
		default:
			// Only level-independent scrubbing (identity, binary) until the
			// thread's content level is known at release.
			scrub(item, "")
			batch.held = append(batch.held, item)
		}
	}
	return batch, nil
}

func (g *Gate) decide(ctx context.Context, item *heldItem, cache map[string]Decision) Decision {
	if item.thread == "" {
		g.mu.Lock()
		g.linkThread(item)
		g.mu.Unlock()
	}
	if item.thread == "" {
		return Decision{Verdict: Undecided}
	}
	key := item.thread + "\x00" + item.harness
	if decision, known := cache[key]; known {
		return decision
	}
	decision := g.config.Resolver.Resolve(ctx, item.thread, item.harness)
	cache[key] = decision
	return decision
}

func (g *Gate) learnTraceThreads(links []traceLink, period capturePeriod) bool {
	if len(links) == 0 {
		return true
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.periodLocked() != period {
		return false
	}
	for _, link := range links {
		if _, known := g.traceThreads[link.id]; !known {
			g.traceOrder = append(g.traceOrder, link.id)
		}
		g.traceThreads[link.id] = link.thread
		if len(g.traceOrder) > maxTraceThreads {
			delete(g.traceThreads, g.traceOrder[0])
			g.traceOrder = g.traceOrder[1:]
		}
	}
	return true
}

func (g *Gate) commit(batch splitBatch, period capturePeriod) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.stats.Forwarded += uint64(len(batch.forwarded))
	g.stats.Unattributable += uint64(batch.unattributable)
	g.stats.Filtered += uint64(batch.filtered)
	if g.periodLocked() != period {
		g.stats.Dropped += uint64(len(batch.held) + batch.dropped)
		return
	}
	g.stats.Dropped += uint64(batch.dropped)
	for _, item := range batch.held {
		g.nextOrder++
		item.order = g.nextOrder
		if item.thread == "" {
			g.waitingForTrace = append(g.waitingForTrace, item)
		} else {
			g.held = append(g.held, item)
		}
		g.heldBytes += item.size
	}
	g.enforceLimitsLocked()
}

func (g *Gate) overLimit() bool {
	return len(g.held)+len(g.waitingForTrace) > g.maxHeldItems || g.heldBytes > maxHeldBytes
}

func (g *Gate) enforceLimitsLocked() {
	if !g.overLimit() {
		return
	}
	// Expiry and trace links can both change priority between release ticks.
	g.refreshHeldLocked()
	// Both queues share the item and byte limits. Shed unlinked traces
	// first and preserve arrival order within each priority.
	for g.overLimit() {
		queue := &g.waitingForTrace
		if len(*queue) == 0 {
			queue = &g.held
			g.stats.EvictedWithThread++
		}
		g.heldBytes -= (*queue)[0].size
		(*queue)[0] = heldItem{}
		*queue = (*queue)[1:]
		g.stats.Evicted++
	}
}

// Caller holds g.mu. A trace link supplies identity, never authorization.
func (g *Gate) linkThread(item *heldItem) bool {
	item.thread = g.traceThreads[item.traceID]
	item.viaTrace = item.thread != ""
	return item.viaTrace
}

// Unlinked traces stay in place until a thread is known. Only a hook can
// authorize them. An expired record never competes for a slot.
func (g *Gate) refreshHeldLocked() {
	now := g.config.Now()
	expire := func(item heldItem) bool {
		if now.Before(item.deadline) {
			return false
		}
		g.heldBytes -= item.size
		g.stats.Expired++
		if item.thread != "" {
			g.stats.ExpiredWithThread++
		}
		return true
	}
	g.held = slices.DeleteFunc(g.held, expire)
	g.waitingForTrace = slices.DeleteFunc(g.waitingForTrace, func(item heldItem) bool {
		if expire(item) {
			return true
		}
		if !g.linkThread(&item) {
			return false
		}
		g.held = append(g.held, item)
		return true
	})
	// Linking an old trace or retrying a failed delivery can reorder items.
	if !slices.IsSortedFunc(g.held, byArrival) {
		slices.SortFunc(g.held, byArrival)
	}
}

func byArrival(a, b heldItem) int { return cmp.Compare(a.order, b.order) }

// Release re-decides held records: newly in-scope ones are forwarded,
// out-of-scope ones dropped, and any past their TTL dropped as expired even
// if a decision has since arrived. The daemon calls it periodically.
func (g *Gate) Release(ctx context.Context) {
	g.mu.Lock()
	period := g.periodLocked()
	if period.paused || len(g.held)+len(g.waitingForTrace) == 0 {
		g.mu.Unlock()
		return
	}
	g.refreshHeldLocked()
	held := g.held
	g.held = nil
	for _, item := range held {
		g.heldBytes -= item.size
	}
	g.mu.Unlock()
	if len(held) == 0 {
		return
	}
	decided := map[string]Decision{}
	var forwarded, kept []heldItem
	var dropped, sent uint64
	for _, item := range held {
		switch decision := g.decide(ctx, &item, decided); decision.Verdict {
		case Forward:
			stampThread(item)
			scrub(item, decision.ContentLevel)
			forwarded = append(forwarded, item)
		case Drop:
			dropped++
		default:
			kept = append(kept, item)
		}
	}
	for _, signal := range []Signal{Logs, Traces} {
		batch := itemsOf(forwarded, signal)
		if len(batch) == 0 {
			continue
		}
		if g.currentPeriod() != period {
			return
		}
		if err := g.forward(ctx, signal, batch); err != nil {
			// The collector is unavailable; keep what is still within its TTL.
			kept = append(kept, batch...)
			continue
		}
		sent += uint64(len(batch))
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	g.stats.Dropped += dropped
	g.stats.Forwarded += sent
	if g.periodLocked() != period {
		g.stats.Dropped += uint64(len(kept))
		return
	}
	for _, item := range kept {
		g.heldBytes += item.size
	}
	g.held = append(kept, g.held...)
	g.enforceLimitsLocked()
}

func itemsOf(items []heldItem, signal Signal) []heldItem {
	var selected []heldItem
	for _, item := range items {
		if item.signal == signal {
			selected = append(selected, item)
		}
	}
	return selected
}

func (g *Gate) forward(ctx context.Context, signal Signal, items []heldItem) error {
	var body []byte
	var err error
	switch signal {
	case Logs:
		merged := plog.NewLogs()
		for _, item := range items {
			if item.signal == Logs {
				// Copied, not moved: a failed forward keeps the held item intact.
				resources := item.logs.ResourceLogs()
				for r := 0; r < resources.Len(); r++ {
					resources.At(r).CopyTo(merged.ResourceLogs().AppendEmpty())
				}
			}
		}
		if merged.LogRecordCount() == 0 {
			return nil
		}
		body, err = plogotlp.NewExportRequestFromLogs(merged).MarshalJSON()
	case Traces:
		merged := ptrace.NewTraces()
		for _, item := range items {
			if item.signal == Traces {
				resources := item.traces.ResourceSpans()
				for r := 0; r < resources.Len(); r++ {
					resources.At(r).CopyTo(merged.ResourceSpans().AppendEmpty())
				}
			}
		}
		if merged.SpanCount() == 0 {
			return nil
		}
		body, err = ptraceotlp.NewExportRequestFromTraces(merged).MarshalJSON()
	}
	if err != nil {
		return err
	}
	return g.config.Forwarder.Forward(ctx, signal, body)
}

type traceLink struct {
	id     pcommon.TraceID
	thread string
}
type incomingBatch struct {
	items  []heldItem
	links  []traceLink
	cutoff time.Time
	filter bool
	counts *splitBatch
}

// Preserve trace links even from internal spans ignored by the collector.
// Only eligible records may teach a link, and only a hook can grant scope.
func (b *incomingBatch) keep(thread string, trace pcommon.TraceID, filtered bool) bool {
	if thread != "" && !trace.IsEmpty() {
		b.links = append(b.links, traceLink{trace, thread})
	}
	if filtered {
		b.counts.filtered++
		return false
	}
	if thread == "" && trace.IsEmpty() {
		b.counts.unattributable++
		return false
	}
	return true
}

func decode(signal Signal, body []byte, protobuf bool, cutoff time.Time, filter bool, counts *splitBatch) (incomingBatch, error) {
	b := incomingBatch{cutoff: cutoff, filter: filter, counts: counts}
	if signal == Logs {
		request := plogotlp.NewExportRequest()
		if err := unmarshal(request.UnmarshalProto, request.UnmarshalJSON, body, protobuf); err != nil {
			return b, err
		}
		b.splitLogs(request.Logs())
	} else {
		request := ptraceotlp.NewExportRequest()
		if err := unmarshal(request.UnmarshalProto, request.UnmarshalJSON, body, protobuf); err != nil {
			return b, err
		}
		b.splitTraces(request.Traces())
	}
	return b, nil
}

func unmarshal(proto, json func([]byte) error, body []byte, protobuf bool) error {
	if protobuf {
		return proto(body)
	}
	return json(body)
}

func (b *incomingBatch) splitLogs(logs plog.Logs) {
	resources := logs.ResourceLogs()
	for r := 0; r < resources.Len(); r++ {
		resource := resources.At(r)
		service := stringAttr(resource.Resource().Attributes(), "service.name")
		scopes := resource.ScopeLogs()
		for s := 0; s < scopes.Len(); s++ {
			records := scopes.At(s).LogRecords()
			for l := 0; l < records.Len(); l++ {
				record := records.At(l)
				if !logSince(record, b.cutoff) {
					b.counts.dropped++
					continue
				}
				thread := threadOf(record.Attributes())
				if !b.keep(thread, record.TraceID(), b.filter && ignoredCodexLog(resource.Resource().Attributes(), record.Attributes())) {
					continue
				}
				single := plog.NewLogs()
				target := single.ResourceLogs().AppendEmpty()
				resource.Resource().CopyTo(target.Resource())
				targetScope := target.ScopeLogs().AppendEmpty()
				scopes.At(s).Scope().CopyTo(targetScope.Scope())
				record.CopyTo(targetScope.LogRecords().AppendEmpty())
				b.items = append(b.items, heldItem{
					signal:  Logs,
					logs:    single,
					harness: service,
					thread:  thread,
					traceID: record.TraceID(),
					size:    approximateSize(record.Attributes()) + len(record.Body().AsString()),
				})
			}
		}
	}
}

func (b *incomingBatch) splitTraces(traces ptrace.Traces) {
	resources := traces.ResourceSpans()
	for r := 0; r < resources.Len(); r++ {
		resource := resources.At(r)
		service := stringAttr(resource.Resource().Attributes(), "service.name")
		scopes := resource.ScopeSpans()
		for s := 0; s < scopes.Len(); s++ {
			spans := scopes.At(s).Spans()
			for i := 0; i < spans.Len(); i++ {
				span := spans.At(i)
				if !spanSince(span, b.cutoff) {
					b.counts.dropped++
					continue
				}
				thread := threadOf(span.Attributes())
				for e := 0; thread == "" && e < span.Events().Len(); e++ {
					thread = threadOf(span.Events().At(e).Attributes())
				}
				if !b.keep(thread, span.TraceID(), b.filter && ignoredCodexSpan(resource.Resource().Attributes(), span.Attributes())) {
					continue
				}
				single := ptrace.NewTraces()
				target := single.ResourceSpans().AppendEmpty()
				resource.Resource().CopyTo(target.Resource())
				targetScope := target.ScopeSpans().AppendEmpty()
				scopes.At(s).Scope().CopyTo(targetScope.Scope())
				span.CopyTo(targetScope.Spans().AppendEmpty())
				size := approximateSize(span.Attributes())
				for e := 0; e < span.Events().Len(); e++ {
					size += approximateSize(span.Events().At(e).Attributes())
				}
				b.items = append(b.items, heldItem{signal: Traces, traces: single, harness: service, thread: thread, traceID: span.TraceID(), size: size})
			}
		}
	}
}

// threadOf reads the agent thread a record belongs to: log events carry
// conversation.id, Codex's turn span carries thread.id.
func threadOf(attributes pcommon.Map) string {
	for _, key := range []string{"conversation.id", "thread.id", "thread_id"} {
		if value := stringAttr(attributes, key); value != "" {
			return value
		}
	}
	return ""
}

func stringAttr(attributes pcommon.Map, key string) string {
	if value, ok := attributes.Get(key); ok {
		return value.AsString()
	}
	return ""
}

func approximateSize(attributes pcommon.Map) int {
	size := 0
	attributes.Range(func(key string, value pcommon.Value) bool {
		size += len(key) + len(value.AsString())
		return true
	})
	return size
}
