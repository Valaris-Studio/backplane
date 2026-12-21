// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package daemon

import (
	"errors"
	"os"
	"time"

	"github.com/Valaris-Studio/backplane/companion/internal/state"
	"github.com/Valaris-Studio/backplane/companion/internal/store"
)

// A gate release can resolve many unknown threads. Share the unchanged
// table between those lookups rather than decoding it for every held record.
// Resolve's mutex owns this cache. File replacement invalidates it immediately
// (in particular a first hook); the one-second lifetime bounds metadata reuse.
type threadTableCache struct {
	root    string
	path    string
	stamp   os.FileInfo
	until   time.Time
	threads state.Threads
}

func (c *threadTableCache) lookup(layout store.Layout, id string, now time.Time) (state.Thread, bool, error) {
	table, err := c.load(layout, now)
	if err != nil {
		return state.Thread{}, false, err
	}
	thread, known := table.Threads[id]
	return thread, known, nil
}

func (c *threadTableCache) load(layout store.Layout, now time.Time) (state.Threads, error) {
	if c.path == "" || c.root != layout.Root {
		*c = threadTableCache{root: layout.Root, path: layout.Threads()}
	}
	before, err := os.Lstat(c.path)
	if errors.Is(err, os.ErrNotExist) {
		c.until = time.Time{}
		return state.Threads{}, nil
	}
	if err != nil {
		c.until = time.Time{}
		return state.Threads{}, err
	}
	if now.Before(c.until) && sameFileVersion(before, c.stamp) {
		return c.threads, nil
	}
	c.until = time.Time{}
	threads, err := state.Load[state.Threads](c.path)
	if err != nil {
		return state.Threads{}, err
	}
	return c.confirm(before, threads, now)
}

func (c *threadTableCache) confirm(before os.FileInfo, threads state.Threads, now time.Time) (state.Threads, error) {
	after, err := os.Lstat(c.path)
	if err != nil {
		return state.Threads{}, err
	}
	if !sameFileVersion(before, after) {
		// Leave the event pending for the next pass instead of deciding
		// against an obsolete directory or spinning on a busy writer.
		return state.Threads{}, errors.New("thread_table_changed")
	}
	c.threads, c.stamp, c.until = threads, after, now.Add(time.Second)
	return threads, nil
}
