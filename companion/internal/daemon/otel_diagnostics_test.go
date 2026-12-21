// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package daemon

import (
	"encoding/json"
	"testing"

	"github.com/Valaris-Studio/backplane/companion/internal/otlpgate"
	"github.com/Valaris-Studio/backplane/companion/internal/state"
)

func TestGatePressureIsVisibleInLocalHealth(t *testing.T) {
	f := codexFixture(t)
	raw := []byte(`{"held":5,"evicted":8,"evicted_with_thread":3,"expired":7,"expired_with_thread":2,"unattributable":59,"filtered":50,"refused":11}`)
	var stats otlpgate.Stats
	if err := json.Unmarshal(raw, &stats); err != nil {
		t.Fatal(err)
	}
	f.daemon.recordOTelHealth(stats, true)
	health, err := state.Load[state.Health](f.layout.Health())
	if err != nil {
		t.Fatal(err)
	}
	payload, err := json.Marshal(health.OTel)
	if err != nil {
		t.Fatal(err)
	}
	var want, got map[string]any
	if json.Unmarshal(raw, &want) != nil || json.Unmarshal(payload, &got) != nil {
		t.Fatal("invalid diagnostics")
	}
	for k, v := range want {
		if got[k] != v {
			t.Errorf("lost local counter %s=%v", k, v)
		}
	}
}
