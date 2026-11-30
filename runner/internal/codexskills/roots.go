// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

// Package codexskills names the working-dir-relative directories Codex CLI
// discovers project skills from. A leaf package so config can validate the
// setting and llm can resolve it against one list.
package codexskills

const (
	// DefaultRoot is verified live against codex-cli 0.144.1.
	DefaultRoot = ".codex/skills"
	// AgentsRoot is the root Codex documents; opt-in until the gated live test
	// has passed against the pinned CLI.
	AgentsRoot = ".agents/skills"
)
