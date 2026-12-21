// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package daemon

import (
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/Valaris-Studio/backplane/companion/internal/agent/codex"
)

func TestRecentDesktopUsageWaitsForAFileChangeAfterACompleteRead(t *testing.T) {
	for _, hooked := range []bool{false, true} {
		t.Run(fmt.Sprintf("hooked=%t", hooked), func(t *testing.T) {
			f := codexContentFixture(t, "standard")
			var path string
			if hooked {
				path = f.startDesktopSession(t, codexDesktopThread, f.repo)
			} else {
				path = hooklessDesktopRollout(t, f, codexDesktopThread, "", f.repo, f.since(t, time.Second))
			}
			// The desktop has no traces to wait for. Keep the file recent on
			// both the fixture clock and the adapter's discovery clock.
			stamp := latest(time.Now(), f.since(t, 2*time.Second))
			if err := os.Chtimes(path, stamp, stamp); err != nil {
				t.Fatal(err)
			}
			f.tick(t)
			cursor := f.daemon.usageCursorPath(codex.ID, codexDesktopThread)
			before, err := os.Stat(cursor)
			if err != nil {
				t.Fatal(err)
			}
			f.since(t, 7*time.Second)
			f.tick(t)
			after, err := os.Stat(cursor)
			if err != nil || !os.SameFile(before, after) {
				t.Error("a complete Desktop cursor was rewritten while the rollout was unchanged")
			}
			appendTo(t, path, rolloutRecord(t, f.since(t, 8*time.Second), codexDesktopThread, "first", 80))
			f.since(t, 9*time.Second)
			f.tick(t)
			assertDesktopUsage(t, f, codexDesktopThread, 80)
			f.daemon = New(f.daemon.config)
			f.since(t, 11*time.Second)
			f.tick(t)
			appendTo(t, path, rolloutRecord(t, f.since(t, 12*time.Second), codexDesktopThread, "second", 15))
			f.since(t, 13*time.Second)
			f.tick(t)
			assertDesktopUsage(t, f, codexDesktopThread, 80, 15)
		})
	}
}

func TestUnchangedCLIRolloutReleasesItsPendingUsageAfterTheTraceWait(t *testing.T) {
	f := desktopFixture(t)
	f.wireCodexTraces(t)
	path := f.startCodexSession(t, desktopThread, f.repo, "codex_cli_rs")
	stamp := f.since(t, 10*time.Second)
	appendTo(t, path, rolloutRecord(t, stamp, desktopThread, "pending", 800))
	if err := os.Chtimes(path, stamp, stamp); err != nil {
		t.Fatal(err)
	}
	f.since(t, 20*time.Second)
	f.tick(t)
	f.since(t, rolloutSettle)
	f.tick(t)
	if len(usageRecords(f.server.Records())) != 0 {
		t.Fatal("usage sent while a trace could still claim it")
	}
	f.since(t, rolloutSettle+20*time.Second)
	f.tick(t)
	f.tick(t)
	if got := fmt.Sprint(usageBy(f.server.Records())); got != "map[codex_cli/poll:[800]]" {
		t.Fatalf("unchanged usage never settled exactly once: %s", got)
	}
}
