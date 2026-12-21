// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package otlpgate

import (
	"strings"

	"go.opentelemetry.io/collector/pdata/pcommon"
)

// Only prefilter signals the bundled beaconjson exporter would discard.
// Leave unfamiliar services and harness overrides to the exporter.
func codexSource(resource, record pcommon.Map) bool {
	for _, attrs := range []pcommon.Map{record, resource} {
		for _, key := range []string{"beacon.harness.name", "harness.name"} {
			if _, ok := attrs.Get(key); ok {
				return false
			}
		}
	}
	name, ok := record.Get("service.name")
	if !ok {
		name, ok = resource.Get("service.name")
	}
	if !ok || name.Type() != pcommon.ValueTypeStr {
		return false
	}
	switch name.Str() {
	case "codex", "codex_cli", "codex-cli", "codex_exec", "codex-tui", "codex_desktop", "codex-app-server":
		return true
	}
	return false
}

func ignoredCodexLog(resource, record pcommon.Map) bool {
	name, ok := record.Get("event.name")
	if !ok {
		name, ok = resource.Get("event.name")
	}
	if !ok || name.Type() != pcommon.ValueTypeStr || !strings.HasPrefix(name.Str(), "codex.") {
		return false
	}
	switch strings.ToLower(strings.TrimSpace(name.Str())) {
	case "codex.conversation_starts", "codex.user_prompt", "codex.tool_decision", "codex.tool_result":
		return false
	}
	return codexSource(resource, record)
}

// Beacon's default IncludeCodexSpans=false keeps completed turn usage.
// Presence, including zero, matters. The span name alone is insufficient.
func ignoredCodexSpan(resource, span pcommon.Map) bool {
	if !codexSource(resource, span) {
		return false
	}
	for _, key := range []string{
		"codex.turn.token_usage.input_tokens",
		"codex.turn.token_usage.cached_input_tokens",
		"codex.turn.token_usage.cache_write_input_tokens",
		"codex.turn.token_usage.output_tokens",
		"codex.turn.token_usage.reasoning_output_tokens",
		"codex.turn.token_usage.total_tokens",
	} {
		if _, ok := span.Get(key); ok {
			return false
		}
		if _, ok := resource.Get(key); ok {
			return false
		}
	}
	return true
}
