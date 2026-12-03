// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package daemon

import (
	"errors"
	"os"
	"sync"

	"github.com/Valaris-Studio/backplane/companion/internal/scope"
)

// The tick loop and OTLP resolver share immutable scope data. Check its files
// on every use so a pause, revocation or mapping edit takes effect immediately;
// reset each tick as well, bounding reuse if a writer preserves file metadata.
type scopeInputCache struct {
	mu    sync.Mutex
	valid bool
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
	paths := [4]string{config.Layout.Policy(), config.Layout.Preferences(), config.Layout.Admission(), config.Layout.Discovered()}
	before, err := statScopeFiles(paths)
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
	after, err := statScopeFiles(paths)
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
