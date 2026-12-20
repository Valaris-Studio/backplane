// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package shim

import (
	"os"
	"strings"
	"testing"
	"time"

	"github.com/Valaris-Studio/backplane/companion/internal/agent"
	"github.com/Valaris-Studio/backplane/companion/internal/agent/hermes"
	"github.com/Valaris-Studio/backplane/companion/internal/inbox"
	"github.com/Valaris-Studio/backplane/companion/internal/state"
	"github.com/Valaris-Studio/backplane/companion/internal/store"
)

func TestPausedHookDoesNotRetainThreadDetails(t *testing.T) {
	for _, pause := range []string{"local", "local without policy", "server"} {
		t.Run(pause, func(t *testing.T) {
			f := newFixture(t, true)
			f.cached.Policy.Installation.EnabledAgents = nil
			f.savePolicy(t)
			send := func(id, cwd string) {
				input := `{"session_id":"` + id + `","transcript_path":"/private/file","cwd":"` + cwd + `","hook_event_name":"SessionStart","model":"gpt-5","permission_mode":"default","source":"startup"}`
				if err := f.shim.Handle("codex", strings.NewReader(input)); err != nil {
					t.Fatal(err)
				}
			}
			send("existing", f.project)
			send("unrelated", f.project)
			if pause == "local without policy" {
				if err := os.Remove(f.layout.Policy()); err != nil {
					t.Fatal(err)
				}
			}
			if pause != "server" {
				if err := store.WriteJSON(f.layout.Preferences(), state.Preferences{Paused: true}); err != nil {
					t.Fatal(err)
				}
			} else {
				f.cached.Policy.Installation.Paused = true
				f.savePolicy(t)
			}
			send("existing", "/private/paused")
			before, err := os.Stat(f.layout.Threads())
			if err != nil {
				t.Fatal(err)
			}
			send("new", "/private/new")
			after, err := os.Stat(f.layout.Threads())
			if err != nil || !os.SameFile(before, after) {
				t.Error("unknown paused thread rewrote local state")
			}
			table, err := state.Load[state.Threads](f.layout.Threads())
			if err != nil || len(table.Threads) != 1 || table.Threads["unrelated"].Cwd != f.project {
				t.Fatalf("new or obsolete thread retained: %d (%v)", len(table.Threads), err)
			}
		})
	}
}

// An asynchronous plugin can deliver an observation after the pause ended.
// The shim didn't start until the plugin's worker drained its queue.
func TestQueuedHookAfterResume(t *testing.T) {
	for _, pause := range []string{"local", "server"} {
		t.Run(pause, func(t *testing.T) {
			f := newFixture(t, true)
			f.shim.Registry = agent.NewRegistry(hermes.New())
			f.cached.Policy.Installation.EnabledAgents = []string{hermes.ID}
			resumed := now.Add(-time.Second)
			if pause == "local" {
				if err := store.WriteJSON(f.layout.Preferences(), state.Preferences{ResumedAt: resumed}); err != nil {
					t.Fatal(err)
				}
			} else {
				f.cached.ResumedAt = resumed
			}
			f.savePolicy(t)
			for _, tc := range []struct {
				stamp string
				want  int
			}{
				{resumed.Add(-time.Microsecond).Format(time.RFC3339Nano), 0},
				{"invalid", 0},
				{"", 0},
				{resumed.Format(time.RFC3339Nano), 1},
			} {
				extra := `,"extra":{"platform":"cli","plugin_schema":"backplane.hermes.v1"`
				if tc.stamp != "" {
					extra += `,"observed_at":"` + tc.stamp + `"`
				}
				input := hook(f.project, "on_session_start", extra+"}")
				if err := f.shim.Handle("hermes", strings.NewReader(input)); err != nil {
					t.Fatal(err)
				}
				if names, err := inbox.List(f.layout.InboxDir()); err != nil || len(names) != tc.want {
					t.Fatalf("observed_at %q: retained %d, want %d: %v", tc.stamp, len(names), tc.want, err)
				}
			}
		})
	}
}

type onRead struct {
	*strings.Reader
	callback func()
}

func (r *onRead) Read(p []byte) (int, error) {
	if r.callback != nil {
		r.callback()
		r.callback = nil
	}
	return r.Reader.Read(p)
}

func TestHookStartedDuringPauseDoesNotSurviveResume(t *testing.T) {
	f := newFixture(t, true)
	clock := now
	f.shim.Now = func() time.Time { return clock }
	if err := store.WriteJSON(f.layout.Preferences(), state.Preferences{Paused: true}); err != nil {
		t.Fatal(err)
	}
	r := &onRead{strings.NewReader(hook(f.project, "UserPromptSubmit", `,"prompt":"private"`)), func() {
		clock = clock.Add(time.Second)
		if err := store.WriteJSON(f.layout.Preferences(), state.Preferences{ResumedAt: clock}); err != nil {
			t.Fatal(err)
		}
	}}
	if err := f.shim.Handle("claude_code", r); err != nil {
		t.Fatal(err)
	}
	if names, err := inbox.List(f.layout.InboxDir()); err != nil || len(names) != 0 {
		t.Fatalf("retained input crossing resume: %v, %v", names, err)
	}
}
