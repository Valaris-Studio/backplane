// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package daemon

import (
	"context"
	"errors"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/Valaris-Studio/backplane/companion/internal/agent"
	"github.com/Valaris-Studio/backplane/companion/internal/agent/codex"
	"github.com/Valaris-Studio/backplane/companion/internal/state"
)

type initialPromptProbe struct {
	codex.Codex
	reads     int
	afterRead func()
	retry     error
}

func (p *initialPromptProbe) ReadInitialPrompt(read agent.InitialPromptRead) (agent.InitialPromptResult, error) {
	p.reads++
	if p.retry != nil {
		if p.reads == 1 {
			return agent.InitialPromptResult{}, nil
		}
		if p.reads == 2 {
			return agent.InitialPromptResult{}, p.retry
		}
	}
	result, err := p.Codex.ReadInitialPrompt(read)
	if p.afterRead != nil {
		p.afterRead()
		p.afterRead = nil
	}
	return result, err
}

func pendingInitialPrompt(t *testing.T) (*fixture, *initialPromptProbe, string, string) {
	t.Helper()
	f := desktopFixture(t)
	p := &initialPromptProbe{}
	f.daemon.config.Registry = registryWith(p)
	f.since(t, 10*time.Second)
	path := f.delegatedCodexSession(t, f.repo, "pending instruction")
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	line := strings.LastIndexByte(strings.TrimSuffix(string(data), "\n"), '\n') + 1
	if line == 0 {
		t.Fatal("fixture must have a separate delegation line")
	}
	if err := os.Truncate(path, int64(line)); err != nil {
		t.Fatal(err)
	}
	return f, p, path, string(data[line:])
}

func TestInitialPromptEOFWaitsForMoreBytes(t *testing.T) {
	f, p, path, line := pendingInitialPrompt(t)
	f.tick(t)
	f.tick(t)
	if p.reads != 1 {
		t.Fatalf("read unchanged startup %d times", p.reads)
	}
	split := len(line) / 2
	appendTo(t, path, line[:split])
	f.tick(t)
	f.tick(t)
	if p.reads != 2 || len(promptRecords(f.server.Records())) != 0 {
		t.Fatal("expected one read of the incomplete prompt")
	}
	appendTo(t, path, line[split:])
	f.tick(t)
	f.daemon = New(f.daemon.config)
	f.tick(t)
	if p.reads != 3 || len(promptRecords(f.server.Records())) != 1 {
		t.Fatal("missing or repeated delegated prompt")
	}
}

func TestInitialPromptEOFDetectsReplacementWithSameSizeAndTime(t *testing.T) {
	f, p, path, _ := pendingInitialPrompt(t)
	f.tick(t)
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	next := path + ".next"
	if err := os.WriteFile(next, data, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(next, info.ModTime(), info.ModTime()); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(next, path); err != nil {
		t.Fatal(err)
	}
	f.tick(t)
	f.tick(t)
	if p.reads != 2 {
		t.Fatalf("replacement should trigger exactly one additional read, got %d total", p.reads)
	}
}

func TestInitialPromptEOFRetainsTheVersionReadBeforeConcurrentAppend(t *testing.T) {
	f, p, path, line := pendingInitialPrompt(t)
	p.afterRead = func() { appendTo(t, path, line) }
	f.tick(t)
	f.tick(t)
	if p.reads != 2 || len(promptRecords(f.server.Records())) != 1 {
		t.Fatal("append between read and return was missed")
	}
}

func TestInitialPromptRetriesErrorsAndResultsWithoutEOF(t *testing.T) {
	f, p, path, _ := pendingInitialPrompt(t)
	p.retry = errors.New("transient read failure")
	thread := state.Thread{Agent: codex.ID, Cwd: f.repo, Transcript: path, FirstSeen: *f.clock}
	for i := range 4 {
		err := f.daemon.pollInitialPrompt(context.Background(), desktopThread, thread)
		if (i == 1 && !errors.Is(err, p.retry)) || (i != 1 && err != nil) {
			t.Fatalf("pass %d: %v", i, err)
		}
	}
	if p.reads != 3 {
		t.Fatalf("only the explicit EOF may suppress another read, got %d reads", p.reads)
	}
}

func TestInitialPromptAfterEOFRechecksAdmission(t *testing.T) {
	f, p, path, line := pendingInitialPrompt(t)
	f.tick(t)
	f.setPaused(t, true)
	*f.clock = f.stamp()
	f.tick(t)
	appendTo(t, path, line)
	f.tick(t)
	if p.reads != 1 || len(promptRecords(f.server.Records())) != 0 {
		t.Fatal("read prompt during pause")
	}
}
