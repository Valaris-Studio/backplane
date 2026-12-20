// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package daemon

import (
	"context"
	"errors"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/Valaris-Studio/backplane/companion/internal/state"
	"github.com/Valaris-Studio/backplane/companion/internal/store"
)

// Each reader can run long after the tick observed its capture windows.
// Exercise those readers without an intervening tick to close the window.
func TestPauseDuringTickExcludesRichHistory(t *testing.T) {
	for _, remote := range []bool{false, true} {
		t.Run(fmt.Sprintf("server=%t", remote), func(t *testing.T) {
			f := newRichFixture(t)
			f.richHook(t, session, f.repo)
			f.appendLines(t, session, textLine("before", f.stamp(), "before"))
			f.tickUntilSettled(t)
			if remote {
				f.server.Lock()
				f.server.Policy.Installation.Paused = true
				f.server.Unlock()
				f.daemon.refreshPolicy(context.Background())
			} else {
				f.setPaused(t, true)
			}
			*f.clock = f.stamp()
			f.appendLines(t, session, textLine("paused", *f.clock, "excluded"))
			if err := f.daemon.pollContent(context.Background()); err != nil {
				t.Fatal(err)
			}
			if f.queueCount(t) != 0 {
				t.Error("staged a paused line under the previous generation")
			}
			f.tickUntilSettled(t)
			if keys := declaredKeys(f); len(keys) != 1 || keys[0] != itemKey("before") {
				t.Fatalf("declared %v", keys)
			}
		})
	}
}

func TestPauseDuringTickExcludesUsageAfterResume(t *testing.T) {
	f := newFixture(t)
	transcript := f.transcript(t, claudeRequest(t, f.stamp(), "m1", "r1", 1, "before"))
	*f.clock = f.stamp()
	f.tick(t)
	f.setPaused(t, true)
	f.transcript(t, claudeRequest(t, f.stamp(), "m2", "r2", 2, "excluded"))
	*f.clock = f.clock.Add(2 * time.Second)
	f.setPreferences(t, state.Preferences{ResumedAt: *f.clock})
	f.boundary(t, "Stop", transcript)
	if err := f.daemon.drainInbox(context.Background()); err != nil {
		t.Fatal(err)
	}
	f.tick(t)
	if got := outputsOf(f.server.Records()); fmt.Sprint(got) != "[1]" {
		t.Fatalf("expected only admitted usage, got %v", got)
	}
}

func TestPauseDuringTickExcludesInitialPromptAfterResume(t *testing.T) {
	f := desktopFixture(t)
	f.setPaused(t, true)
	f.since(t, 10*time.Second)
	path := f.delegatedCodexSession(t, f.repo, "excluded")
	thread := state.Thread{Agent: "codex_cli", Cwd: f.repo, FirstSeen: *f.clock, Transcript: path}
	f.setPreferences(t, state.Preferences{ResumedAt: f.since(t, 20*time.Second)})
	if err := f.daemon.pollInitialPrompt(context.Background(), desktopThread, thread); err != nil {
		t.Fatal(err)
	}
	f.tick(t)
	if got := len(promptRecords(f.server.Records())); got != 0 {
		t.Fatalf("captured %d paused prompts", got)
	}
}

func TestPausedDiscoveryDoesNotPersistNewSessionPaths(t *testing.T) {
	for _, remote := range []bool{false, true} {
		t.Run(fmt.Sprintf("remote=%t", remote), func(t *testing.T) {
			f := codexContentFixture(t, "rich")
			setPaused := func(on bool) {
				if !remote {
					f.setPaused(t, on)
					return
				}
				f.server.Lock()
				f.server.Policy.Installation.Paused = on
				f.server.Unlock()
				f.forcePolicyRefresh(t)
			}
			setPaused(true)
			f.tick(t)
			*f.clock = f.stamp()
			path := hooklessDesktopRollout(t, f, codexDesktopThread, "", f.repo, *f.clock)
			appendTo(t, path, rolloutRecord(t, f.stamp(), codexDesktopThread, "excluded", 777))
			discoverDesktop(t, f)
			check := func(want bool) {
				t.Helper()
				var sources contentSources
				err := store.ReadJSON(f.daemon.contentSourcesPath(), maxSourceTableBytes, &sources)
				if err != nil && !errors.Is(err, os.ErrNotExist) {
					t.Fatal(err)
				}
				if _, got := sources.Sources[sourceKey(path)]; got != want {
					t.Errorf("recorded path=%t, want %t", got, want)
				}
			}
			check(false)
			if _, err := os.Stat(f.daemon.usageCursorPath("codex_cli", codexDesktopThread)); !errors.Is(err, os.ErrNotExist) {
				t.Errorf("paused discovery persisted a cursor: %v", err)
			}
			setPaused(false)
			discoverDesktop(t, f)
			check(true)
			appendTo(t, path, rolloutRecord(t, f.stamp(), codexDesktopThread, "new", 800))
			discoverDesktop(t, f)
			assertDesktopUsage(t, f, codexDesktopThread, 800)
		})
	}
}
