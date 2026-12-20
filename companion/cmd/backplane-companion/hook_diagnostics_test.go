// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package main

import (
	"encoding/json"
	"testing"

	"github.com/Valaris-Studio/backplane/companion/internal/buildinfo"
)

func TestHookDiagnosticsReportInvokerVersionInStatus(t *testing.T) {
	h := newHarness(t)
	h.connect(t)
	if got := h.hook(t, `{"cwd":`); got != "{}" {
		t.Fatalf("invalid hook got %q", got)
	}
	if err := h.run(t, "status"); err != nil {
		t.Fatal(err)
	}
	var report struct {
		Health struct {
			Errors uint64                                          `json:"hook_errors"`
			Last   string                                          `json:"hook_last_error"`
			Groups []struct{ Version, Agent, Stage, Cause string } `json:"hook_error_groups"`
		} `json:"health"`
	}
	if err := json.Unmarshal(h.stdout.Bytes(), &report); err != nil {
		t.Fatal(err)
	}
	health := report.Health
	if health.Errors != 1 || health.Last != "invalid_hook_payload" || len(health.Groups) != 1 {
		t.Fatalf("hook health %+v", health)
	}
	if group := health.Groups[0]; group.Agent != "claude_code" || group.Version != buildinfo.Version || group.Stage != "parse" || group.Cause != health.Last {
		t.Fatalf("hook diagnostics %+v", group)
	}
}
