// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package main

import (
	"context"
	"testing"
	"time"

	"github.com/Valaris-Studio/backplane/companion/internal/store"
)

func TestResumePersistsCutoffOnlyOnTransition(t *testing.T) {
	h := newHarness(t)
	layout, err := h.app.layout()
	if err != nil {
		t.Fatal(err)
	}
	clock := time.Now().UTC()
	h.app.now = func() time.Time { return clock }
	for i, paused := range []bool{true, false, false} {
		if err := h.app.writePaused(context.Background(), paused); err != nil {
			t.Fatal(err)
		}
		var saved struct {
			Resumed time.Time `json:"resumed_at"`
		}
		if err := store.ReadJSON(layout.Preferences(), 1<<20, &saved); err != nil {
			t.Fatal(err)
		}
		if i == 0 && !saved.Resumed.IsZero() || i > 0 && !saved.Resumed.Equal(clock.Add(time.Duration(1-i)*time.Second)) {
			t.Fatalf("unexpected cutoff at step %d: %v", i, saved.Resumed)
		}
		clock = clock.Add(time.Second)
	}
}
