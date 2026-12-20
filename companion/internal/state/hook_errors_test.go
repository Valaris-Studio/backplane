// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package state

import (
	"fmt"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Valaris-Studio/backplane/companion/internal/store"
)

func TestHookFailureGroupsRejectOversizedAndPathLikeMetadata(t *testing.T) {
	layout, err := store.Open(filepath.Join(t.TempDir(), "data"))
	if err != nil {
		t.Fatal(err)
	}
	failure := HookFailure{Agent: strings.Repeat("x", 1000), Version: "/private/secret", Stage: "parse", Cause: "invalid_hook_payload"}
	if err := RecordHookFailure(layout, failure.Cause, failure, time.Now()); err != nil {
		t.Fatal(err)
	}
	h, err := Load[Health](layout.Health())
	if err != nil || len(h.HookErrorGroups) != 1 {
		t.Fatalf("missing hook group: %v", err)
	}
	if g := h.HookErrorGroups[0]; g.Version != "unknown" || g.Agent != "unknown" {
		t.Fatal("unbounded metadata or a path reached health")
	}
}

func TestHookFailureGroupsBoundRecentVersionsWithoutLosingTotals(t *testing.T) {
	layout, err := store.Open(filepath.Join(t.TempDir(), "data"))
	if err != nil {
		t.Fatal(err)
	}
	start := time.Date(2026, 12, 20, 12, 0, 0, 0, time.FixedZone("local", -3*3600))
	failure := HookFailure{Agent: "codex_cli", Stage: "thread", Cause: "lock_timeout"}
	for index := 0; index < 18; index++ {
		version := index
		if index == 16 {
			version = 0 // keep the oldest group by using it again
		}
		failure.Version = fmt.Sprintf("0.1.0-preview.%d", version)
		if err := RecordHookFailure(layout, "internal_error", failure, start.Add(time.Duration(index)*time.Minute)); err != nil {
			t.Fatal(err)
		}
	}
	h, err := Load[Health](layout.Health())
	if err != nil || h.HookErrors != 18 || len(h.HookErrorGroups) != 16 {
		t.Fatalf("totals: %+v %v", h, err)
	}
	groups := h.HookErrorGroups
	if groups[0].Version != failure.Version || groups[1].Version != "0.1.0-preview.0" || groups[15].Version != "0.1.0-preview.2" {
		t.Fatalf("eviction order: %+v", groups)
	}
	if g := groups[1]; g.Count != 2 || g.FirstAt != start.UTC() || g.LastAt != start.Add(16*time.Minute).UTC() {
		t.Fatalf("repeated failure: %+v", g)
	}
}
