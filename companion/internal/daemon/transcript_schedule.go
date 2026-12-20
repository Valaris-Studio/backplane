// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package daemon

// A pass at capacity may have left earlier sessions untouched. A large
// file can also take several passes even with no other sessions due.
func (d *Daemon) historyDrainPending() bool {
	if !d.windowsDurable || d.sourcesDirty || d.lastContentPass.opened >= maxContentSources {
		return true
	}
	if d.sources != nil {
		for _, source := range d.sources.Sources {
			if source.Behind || source.Draining {
				return true
			}
		}
	}
	return false
}
