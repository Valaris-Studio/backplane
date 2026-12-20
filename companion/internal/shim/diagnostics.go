// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package shim

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"syscall"
	"time"

	"github.com/Valaris-Studio/backplane/companion/internal/state"
)

// Keep the original typed error for Handle callers. Only the fixed stage
// and cause codes reach disk, never the wrapped error's text.
type stageError struct {
	stage string
	err   error
}

func (e *stageError) Error() string { return e.err.Error() }
func (e *stageError) Unwrap() error { return e.err }

func atStage(stage string, err error) error {
	if err == nil {
		return nil
	}
	return &stageError{stage, err}
}

// HandleAndRecord keeps every successful or ignored hook off the health
// write path. The caller still answers the agent with "{}" on failure.
func (s Shim) HandleAndRecord(agentName string, input io.Reader) {
	s.HandleAndRecordAt(agentName, input, s.Now())
}

// HandleAndRecordAt includes time spent receiving a socket frame when
// checking whether the hook crossed a pause boundary.
func (s Shim) HandleAndRecordAt(agentName string, input io.Reader, started time.Time) {
	err := s.handle(agentName, input, started)
	if err == nil {
		return
	}
	id, stage := "unknown", "unknown"
	if adapter, lookupErr := s.Registry.Lookup(agentName); lookupErr == nil {
		id = adapter.ID()
	}
	var failure *stageError
	if errors.As(err, &failure) {
		stage = failure.stage
	}
	code := errorCode(err)
	s.recordFailure(code, id, stage, failureCause(code, stage, err))
}

// RecordFailure counts a socket refusal before a trusted adapter is known.
func (s Shim) RecordFailure(code string) {
	switch code {
	case "hook_invalid_framing", "hook_agent_not_served", "hook_payload_too_large", "hook_read_timeout":
	default:
		code = "internal_error"
	}
	s.recordFailure(code, "unknown", "socket", code)
}

func (s Shim) recordFailure(code, id, stage, cause string) {
	if _, err := os.Stat(s.Layout.Root); err != nil {
		return
	}
	state.RecordHookFailure(s.Layout, code, state.HookFailure{
		Agent: id, Version: s.Version, Stage: stage, Cause: cause,
	}, s.Now())
}

func failureCause(code, stage string, err error) string {
	if code != "internal_error" {
		return code
	}
	var syntax *json.SyntaxError
	var mismatch *json.UnmarshalTypeError
	var path *os.PathError
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		if stage == "thread" || stage == "discovery" {
			return "lock_timeout"
		}
		return "timeout"
	case errors.Is(err, os.ErrPermission):
		return "permission_denied"
	case errors.Is(err, syscall.ENOSPC):
		return "disk_full"
	case errors.As(err, &mismatch):
		return "invalid_type"
	case stage == "read" && errors.Is(err, io.ErrUnexpectedEOF):
		return "unexpected_eof"
	case errors.As(err, &syntax), errors.Is(err, io.EOF), errors.Is(err, io.ErrUnexpectedEOF):
		return "invalid_json"
	case errors.As(err, &path):
		return "filesystem"
	default:
		return "internal_error"
	}
}
