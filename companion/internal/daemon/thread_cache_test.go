// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package daemon

import (
	"context"
	"fmt"
	"os"
	"runtime"
	"testing"

	"github.com/Valaris-Studio/backplane/companion/internal/otlpgate"
	"github.com/Valaris-Studio/backplane/companion/internal/state"
	"github.com/Valaris-Studio/backplane/companion/internal/store"
)

func TestUnknownTelemetryDoesNotDecodeTheThreadTablePerRecord(t *testing.T) {
	measure := func(count int) float64 {
		d := scopeReadFixture(t, 1)
		threads := state.Threads{Threads: map[string]state.Thread{}}
		for i := range count {
			threads.Threads[fmt.Sprint(i)] = state.Thread{Agent: "codex_cli", Cwd: "/work/project", SeenAt: now}
		}
		if err := store.WriteJSON(d.config.Layout.Threads(), threads); err != nil {
			t.Fatal(err)
		}
		return testing.AllocsPerRun(20, func() {
			if got := d.Resolve(context.Background(), "not-yet-known", "codex_cli"); got.Verdict != otlpgate.Undecided {
				t.Fatal("unknown thread was admitted")
			}
		})
	}
	small, large := measure(1), measure(512)
	if large > small+20 {
		t.Fatalf("unknown telemetry rereads all sessions: 1 thread %.0f allocations; 512 threads %.0f", small, large)
	}
}

func TestCachedThreadTableNoticesAFirstHookImmediately(t *testing.T) {
	f := codexFixture(t)
	ctx := context.Background()
	f.thread(t, "existing", f.repo)
	if got := f.daemon.Resolve(ctx, "new-thread", "codex_cli"); got.Verdict != otlpgate.Undecided {
		t.Fatal(got)
	}
	f.thread(t, "new-thread", f.repo)
	if got := f.daemon.Resolve(ctx, "new-thread", "codex_cli"); got.Verdict != otlpgate.Forward {
		t.Fatal("first hook hidden by cached table", got)
	}
	// Once the decision expires, removing or invalidating the table must
	// never allow the last cached working directory to keep forwarding.
	f.daemon.resolved = nil
	if err := os.Remove(f.layout.Threads()); err != nil {
		t.Fatal(err)
	}
	if got := f.daemon.Resolve(ctx, "new-thread", "codex_cli"); got.Verdict != otlpgate.Undecided {
		t.Fatal("removed table still forwards", got)
	}
	f.thread(t, "new-thread", f.repo)
	if got := f.daemon.Resolve(ctx, "new-thread", "codex_cli"); got.Verdict != otlpgate.Forward {
		t.Fatal("restored table ignored", got)
	}
	f.daemon.resolved = nil
	if runtime.GOOS != "windows" {
		if err := os.Chmod(f.layout.Threads(), 0o644); err != nil {
			t.Fatal(err)
		}
		if got := f.daemon.Resolve(ctx, "new-thread", "codex_cli"); got.Verdict != otlpgate.Undecided {
			t.Fatal("unsafe table still forwards", got)
		}
	}
}
