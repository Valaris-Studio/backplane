// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package daemon

import (
	"errors"
	"os"
	"sync"
	"time"

	"github.com/Valaris-Studio/backplane/companion/internal/scope"
)

// The tick loop and OTLP resolver share immutable scope data. Check its files
// on every use so a pause, revocation or mapping edit takes effect immediately;
// reset each tick as well, bounding reuse if a writer preserves file metadata.
type scopeInputCache struct {
	mu    sync.Mutex
	valid bool
	root  string
	paths [4]string
	files scopeFiles
	input scope.Input
}

type scopeFiles [4]os.FileInfo

func (c *scopeInputCache) reset() {
	c.mu.Lock()
	c.valid = false
	c.mu.Unlock()
}

func (c *scopeInputCache) load(config Config) (scope.Input, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.loadLocked(config)
}

func capturePaused(input scope.Input) bool {
	return input.LocalPaused || input.Policy != nil && input.Policy.Policy.Installation.Paused
}

func (c *scopeInputCache) telemetryBoundary(config Config) (bool, time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()
	// Only a confirmed pause can skip unrelated admission and discovery
	// reads. Both pause sources also carry the resume cutoff.
	if c.valid && c.root == config.Layout.Root && capturePaused(c.input) && c.pauseFilesUnchanged() {
		return true, c.input.ResumedAt
	}
	input, err := c.loadLocked(config)
	return err != nil || capturePaused(input), input.ResumedAt
}

func (c *scopeInputCache) pauseFilesUnchanged() bool {
	for index, path := range c.paths[:2] {
		info, err := os.Lstat(path)
		if err != nil && !errors.Is(err, os.ErrNotExist) || !sameFileVersion(info, c.files[index]) {
			return false
		}
	}
	return true
}

func (c *scopeInputCache) loadLocked(config Config) (scope.Input, error) {
	if c.paths[0] == "" || c.root != config.Layout.Root {
		c.valid = false
		c.root = config.Layout.Root
		c.paths = [4]string{config.Layout.Policy(), config.Layout.Preferences(), config.Layout.Admission(), config.Layout.Discovered()}
	}
	before, err := statScopeFiles(c.paths)
	if err == nil && c.valid && before.same(c.files) {
		input := c.input
		input.Now = config.Now()
		return input, nil
	}
	c.valid = false
	input, loadErr := ScopeInput(config.Layout, config.InstallationID, config.Home, config.TempDirs, config.Now())
	if err != nil || loadErr != nil {
		return input, loadErr
	}
	after, err := statScopeFiles(c.paths)
	if err == nil && before.same(after) {
		c.input, c.files, c.valid = input, after, true
	}
	return input, nil
}

func statScopeFiles(paths [4]string) (scopeFiles, error) {
	var files scopeFiles
	for index, path := range paths {
		info, err := os.Lstat(path)
		if err != nil && !errors.Is(err, os.ErrNotExist) {
			return files, err
		}
		files[index] = info
	}
	return files, nil
}

func (files scopeFiles) same(other scopeFiles) bool {
	for index, info := range files {
		if !sameFileVersion(info, other[index]) {
			return false
		}
	}
	return true
}

func sameFileVersion(info, previous os.FileInfo) bool {
	if info == nil || previous == nil {
		return info == nil && previous == nil
	}
	return os.SameFile(info, previous) && info.Mode() == previous.Mode() && info.Size() == previous.Size() && info.ModTime().Equal(previous.ModTime())
}
