// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package daemon

import (
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Valaris-Studio/backplane/companion/internal/store"
)

func TestContentSourcesSurviveRestartWithLongPaths(t *testing.T) {
	d := scopeReadFixture(t, 1)
	root := d.config.Layout.Root
	cwd := filepath.Join(root, strings.Repeat("workspace-", 18))
	dir := filepath.Join(root, strings.Repeat("session-", 22))
	sources := make(map[string]contentSource)
	for i := range 2048 {
		id := fmt.Sprintf("01a11e78-585e-7f63-af3f-%012x", i)
		path := filepath.Join(dir, "rollout-"+id+".jsonl")
		sources[path] = contentSource{
			Agent: "codex_cli", Harness: "codex_desktop", SessionID: id, Cwd: cwd,
			FirstSeen: now.Add(-time.Hour), SeenAt: now, Behind: i == 0, Draining: i == 0,
		}
	}
	d.sources, d.sourcesDirty = &contentSources{Sources: sources}, true
	if err := d.saveContentSources(); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(d.contentSourcesPath())
	if err != nil || info.Size() <= 1<<20 {
		t.Fatal("fixture must exceed the generic state limit")
	}
	restarted := New(d.config)
	restarted.loadContentSources()
	if !maps.Equal(restarted.sources.Sources, sources) {
		t.Fatalf("restart changed source state: retained %d of %d sources (%d bytes)", len(restarted.sources.Sources), len(sources), info.Size())
	}
}

func TestInvalidContentSourcesStartEmpty(t *testing.T) {
	d := scopeReadFixture(t, 1)
	if err := store.EnsurePrivateDir(d.config.Layout.RichDir()); err != nil {
		t.Fatal(err)
	}
	path := d.contentSourcesPath()
	checkEmpty := func() {
		t.Helper()
		restarted := New(d.config)
		restarted.loadContentSources()
		if restarted.sources.Sources == nil || len(restarted.sources.Sources) != 0 {
			t.Fatal("unreadable content sources must yield an empty, writable table")
		}
	}
	checkEmpty()
	if err := os.WriteFile(path, []byte(`{"sources":{"good":{},"bad":{"behind":"invalid"}}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	checkEmpty()
	if err := os.WriteFile(path, []byte(`{"sources":{"good":{}}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Truncate(path, maxSourceTableBytes+1); err != nil {
		t.Fatal(err)
	}
	checkEmpty()
}
