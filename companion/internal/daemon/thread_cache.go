// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package daemon

import (
	"os"
	"time"

	"github.com/Valaris-Studio/backplane/companion/internal/state"
)

// A gate release can resolve many unknown threads. Share the unchanged
// table between those lookups rather than decoding it for every held record.
// Resolve's mutex owns this cache. File replacement invalidates it immediately
// (in particular a first hook); the one-second lifetime bounds metadata reuse.
type threadTableCache struct {
	stamp   os.FileInfo
	until   time.Time
	threads state.Threads
}

func (c *threadTableCache) load(path string, now time.Time) (state.Threads, error) {
	before, statErr := os.Lstat(path)
	if statErr == nil && now.Before(c.until) && sameFileVersion(before, c.stamp) {
		return c.threads, nil
	}
	c.until = time.Time{}
	threads, err := state.Load[state.Threads](path)
	if err != nil || statErr != nil {
		return threads, err
	}
	after, err := os.Lstat(path)
	if err == nil && sameFileVersion(before, after) {
		c.threads, c.stamp, c.until = threads, after, now.Add(time.Second)
	}
	return threads, nil
}
