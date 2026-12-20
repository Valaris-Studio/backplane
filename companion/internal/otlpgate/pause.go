// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package otlpgate

import (
	"time"

	"go.opentelemetry.io/collector/pdata/pcommon"
)

// A resolver with a global capture switch can reject a whole batch before
// decoding it, including spans which do not yet have a thread.
type boundarySource interface {
	TelemetryBoundary() (paused bool, resumedAt time.Time)
}

type capturePeriod struct {
	paused     bool
	resumedAt  time.Time
	generation uint64
}

func (g *Gate) periodLocked() capturePeriod {
	source, ok := g.config.Resolver.(boundarySource)
	if !ok {
		return g.period
	}
	paused, resumed := source.TelemetryBoundary()
	if paused != g.period.paused || !resumed.Equal(g.period.resumedAt) {
		g.period = capturePeriod{paused: paused, resumedAt: resumed, generation: g.period.generation + 1}
		g.stats.Dropped += uint64(len(g.held))
		g.held, g.heldBytes = nil, 0
		clear(g.traceThreads)
		g.traceOrder = nil
	}
	return g.period
}

func (g *Gate) currentPeriod() capturePeriod {
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.periodLocked()
}

// An exporter can flush a batch after capture resumes. Require a source
// timestamp at or after the cutoff. A span can also straddle the pause.
func (item heldItem) since(cutoff time.Time) bool {
	if cutoff.IsZero() {
		return true
	}
	timely := func(at pcommon.Timestamp) bool { return at != 0 && !at.AsTime().Before(cutoff) }
	if item.signal == Logs {
		record := item.logs.ResourceLogs().At(0).ScopeLogs().At(0).LogRecords().At(0)
		when := record.Timestamp()
		if raw := stringAttr(record.Attributes(), "event.timestamp"); raw != "" {
			stamp, err := time.Parse(time.RFC3339Nano, raw)
			if err != nil || stamp.Before(cutoff) {
				return false
			}
			return when == 0 || timely(when)
		}
		return timely(when)
	}
	span := item.traces.ResourceSpans().At(0).ScopeSpans().At(0).Spans().At(0)
	if !timely(span.StartTimestamp()) {
		return false
	}
	for i := 0; i < span.Events().Len(); i++ {
		if at := span.Events().At(i).Timestamp(); at != 0 && !timely(at) {
			return false
		}
	}
	return true
}
