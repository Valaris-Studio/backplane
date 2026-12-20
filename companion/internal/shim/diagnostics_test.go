// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package shim

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"os"
	"strings"
	"syscall"
	"testing"
	"testing/iotest"
	"time"

	"github.com/Valaris-Studio/backplane/companion/internal/state"
	"github.com/Valaris-Studio/backplane/companion/internal/store"
)

// Check the on-disk format without depending on unexported diagnostic types.
type diagnostic struct {
	Agent   string    `json:"agent"`
	Stage   string    `json:"stage"`
	Cause   string    `json:"cause"`
	Count   uint64    `json:"count"`
	FirstAt time.Time `json:"first_at"`
	LastAt  time.Time `json:"last_at"`
}

func (f *fixture) hookFailures(t *testing.T) []diagnostic {
	t.Helper()
	body, err := os.ReadFile(f.layout.Health())
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(body, []byte("SENTINEL")) || bytes.Contains(body, []byte(f.home)) || bytes.Contains(body, []byte("sess-1")) {
		t.Fatal("hook diagnostics exposed caller data")
	}
	var h struct {
		Groups []diagnostic `json:"hook_error_groups"`
	}
	if err := json.Unmarshal(body, &h); err != nil {
		t.Fatal(err)
	}
	return h.Groups
}

func TestHookDiagnosticsKeepLegacyTotalsAndGroupKnownCauses(t *testing.T) {
	f := newFixture(t, true)
	if err := store.WriteJSON(f.layout.Health(), state.Health{HookErrors: 52, HookLastError: "internal_error", NormalizeFailures: 3}); err != nil {
		t.Fatal(err)
	}
	if err := store.WriteFileAtomic(f.layout.Preferences(), []byte(`{"paused":"SENTINEL"}`)); err != nil {
		t.Fatal(err)
	}
	input := hook(f.project, "UserPromptSubmit", `,"prompt":"SENTINEL"`)
	f.shim.HandleAndRecord("claude-code", strings.NewReader(input))
	f.shim.HandleAndRecord("claude-code", iotest.ErrReader(errors.New("SENTINEL from a reader")))
	later := now.Add(time.Minute)
	f.shim.Now = func() time.Time { return later }
	f.shim.HandleAndRecord("claude_code", strings.NewReader(input))
	h, err := state.Load[state.Health](f.layout.Health())
	if err != nil || h.HookErrors != 55 || h.HookLastError != "internal_error" || !h.HookLastErrorAt.Equal(later) || h.NormalizeFailures != 3 {
		t.Fatalf("legacy health changed: %+v %v", h, err)
	}
	groups := f.hookFailures(t)
	if len(groups) != 2 || groups[0] != (diagnostic{"claude_code", "preferences", "invalid_type", 2, now, later}) || groups[1] != (diagnostic{"claude_code", "read", "internal_error", 1, now, now}) {
		t.Fatalf("diagnostics: %+v", groups)
	}
	if err := os.Remove(f.layout.Preferences()); err != nil {
		t.Fatal(err)
	}
	before, err := os.Stat(f.layout.Health())
	if err != nil {
		t.Fatal(err)
	}
	f.shim.HandleAndRecord("claude-code", strings.NewReader(input))
	after, err := os.Stat(f.layout.Health())
	if err != nil || !os.SameFile(before, after) || before.ModTime() != after.ModTime() {
		t.Fatal("successful hook rewrote health")
	}
}

func TestHookDiagnosticsRedactUntrustedNamesAndSocketMessages(t *testing.T) {
	f := newFixture(t, true)
	f.shim.HandleAndRecord("SENTINEL/untrusted", strings.NewReader("SENTINEL"))
	f.shim.RecordFailure("SENTINEL: arbitrary error")
	f.shim.RecordFailure("hook_invalid_framing")
	groups := f.hookFailures(t)
	if len(groups) != 3 || groups[0].Stage != "socket" || groups[0].Cause != "hook_invalid_framing" || groups[1].Cause != "internal_error" || groups[2].Agent != "unknown" || groups[2].Cause != "unknown_agent" {
		t.Fatalf("untrusted input: %+v", groups)
	}
}

func TestHookDiagnosticsClassifyReadErrorsWithoutPaths(t *testing.T) {
	for _, tc := range []struct {
		err  error
		want string
	}{
		{io.ErrUnexpectedEOF, "unexpected_eof"},
		{os.ErrPermission, "permission_denied"},
		{syscall.ENOSPC, "disk_full"},
		{os.ErrClosed, "filesystem"},
	} {
		t.Run(tc.want, func(t *testing.T) {
			f := newFixture(t, true)
			reader := iotest.ErrReader(&os.PathError{Op: "read", Path: "SENTINEL", Err: tc.err})
			f.shim.HandleAndRecord("claude-code", reader)
			groups := f.hookFailures(t)
			if len(groups) != 1 || groups[0].Stage != "read" || groups[0].Cause != tc.want {
				t.Fatalf("diagnostics: %+v", groups)
			}
		})
	}
}

func TestHookDiagnosticsDistinguishThreadLockTimeout(t *testing.T) {
	f := newFixture(t, true)
	lock, err := store.Lock(t.Context(), f.layout.StateLock())
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if lock != nil {
			lock.Unlock()
		}
	}()
	// Keep the lock through the thread write but release it when the
	// shim requests the failure timestamp so it can record the error.
	reads := 0
	f.shim.Now = func() time.Time {
		reads++
		if reads == 4 {
			if err := lock.Unlock(); err != nil {
				t.Fatal(err)
			}
			lock = nil
		}
		return now
	}
	f.shim.HandleAndRecord("codex", strings.NewReader(hook(f.project, "UserPromptSubmit", `,"prompt":"SENTINEL","permission_mode":"default","model":"gpt-5","transcript_path":null,"turn_id":"t1"`)))
	groups := f.hookFailures(t)
	if len(groups) != 1 || groups[0] != (diagnostic{"codex_cli", "thread", "lock_timeout", 1, now, now}) {
		t.Fatalf("lock failure: %+v", groups)
	}
}
