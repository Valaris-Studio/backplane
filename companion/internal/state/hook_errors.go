// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package state

import (
	"context"
	"slices"
	"time"

	"github.com/Valaris-Studio/backplane/companion/internal/store"
)

const (
	maxErrorCodeBytes  = 64
	maxHookErrorGroups = 16
)

// HookFailure groups only canonical adapter IDs, build stamps and fixed
// diagnostic codes. Raw hook input and error messages never belong here.
type HookFailure struct {
	Agent   string `json:"agent"`
	Version string `json:"version"`
	Stage   string `json:"stage"`
	Cause   string `json:"cause"`
}

type HookErrorGroup struct {
	HookFailure
	Count   uint64    `json:"count"`
	FirstAt time.Time `json:"first_at"`
	LastAt  time.Time `json:"last_at"`
}

func RecordHookError(layout store.Layout, code string, now time.Time) error {
	return RecordHookFailure(layout, code, HookFailure{}, now)
}

// RecordHookFailure updates the lifetime total and recent groups in one write
// under the original hook lock budget.
func RecordHookFailure(layout store.Layout, code string, failure HookFailure, now time.Time) error {
	ctx, cancel := context.WithTimeout(context.Background(), hotPathLockWait)
	defer cancel()
	if len(code) > maxErrorCodeBytes {
		code = code[:maxErrorCodeBytes]
	}
	now = now.UTC()
	return Update(ctx, layout, layout.Health(), func(health *Health) bool {
		health.HookErrors++
		health.HookLastError = code
		health.HookLastErrorAt = now
		if failure != (HookFailure{}) {
			health.recordHookGroup(failure, now)
		}
		return true
	})
}

func (h *Health) recordHookGroup(failure HookFailure, now time.Time) {
	failure.Agent = hookLabel(failure.Agent)
	failure.Version = hookLabel(failure.Version)
	groups := h.HookErrorGroups[:min(len(h.HookErrorGroups), maxHookErrorGroups)]
	i := slices.IndexFunc(groups, func(g HookErrorGroup) bool { return g.HookFailure == failure })
	group := HookErrorGroup{HookFailure: failure, FirstAt: now}
	if i >= 0 {
		group = groups[i]
	} else {
		if len(groups) < maxHookErrorGroups {
			groups = append(groups, HookErrorGroup{})
		}
		i = len(groups) - 1
	}
	group.Count++
	group.LastAt = now
	copy(groups[1:], groups[:i])
	groups[0] = group
	h.HookErrorGroups = groups
}

// Adapter IDs and build stamps are supplied by the registry and linker.
// Reject unexpected formats whole, instead of retaining part of a path.
func hookLabel(value string) string {
	if value == "" || len(value) > maxErrorCodeBytes {
		return "unknown"
	}
	for _, c := range value {
		switch {
		case 'a' <= c && c <= 'z', 'A' <= c && c <= 'Z', '0' <= c && c <= '9':
		case c == '_', c == '-', c == '.', c == '+':
		default:
			return "unknown"
		}
	}
	return value
}
