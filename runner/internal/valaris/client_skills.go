// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package valaris

import (
	"context"
	"fmt"
	"io"
	"net/http"
	neturl "net/url"
	"strings"
	"time"
)

// AssignmentSkill is one workspace skill bound to the card's board, as the
// backend resolved it for this assignment. Mirrors the backend response shape
// in app/schemas/agents/assignment.py — keep JSON tags in sync, same commit.
//
// Version + ContentHash are what make materialization cacheable: the runner
// fetches a version's files once per content hash and reuses the cached copy
// for every later card that resolves to the same hash.
type AssignmentSkill struct {
	Slug        string `json:"slug"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Version     int    `json:"version"`
	ContentHash string `json:"content_hash"`
}

// SkillFile is one file inside a published skill version. Path is relative to
// the skill's own directory (SKILL.md at the root, plus any nested references).
//
// Executable is the source's git mode 100755, stored by the backend; absent on
// a backend that predates it, which reads as false.
//
// A binary file has no Content: its bytes come from FetchSkillFileBytes, and
// SHA256 (lowercase hex) and Size describe those bytes.
type SkillFile struct {
	Path       string `json:"path"`
	Content    string `json:"content"`
	Executable bool   `json:"executable"`
	Binary     bool   `json:"binary"`
	SHA256     string `json:"sha256"`
	Size       int64  `json:"size"`
}

// SkillVersionFiles is the published content of a single skill version.
type SkillVersionFiles struct {
	Version     int         `json:"version"`
	ContentHash string      `json:"content_hash"`
	Files       []SkillFile `json:"files"`
}

// FetchSkillVersionFiles downloads one published skill version's files.
// binary=manifest lists binary files by digest and size, without their bytes;
// without it the backend refuses a version that has binary files
// (409 binary_files_need_newer_client).
func (c *Client) FetchSkillVersionFiles(
	ctx context.Context, workspaceSlug, skillSlug string, version int,
) (*SkillVersionFiles, error) {
	url := fmt.Sprintf("%s/api/workspaces/%s/skills/%s/versions/%d?binary=manifest",
		c.baseURL, workspaceSlug, skillSlug, version)
	return jsonGet[*SkillVersionFiles](ctx, c, url)
}

const (
	skillFileFetchTimeout      = 60 * time.Second
	skillFileErrorBodyMaxBytes = 64 << 10
)

// FetchSkillFileBytes downloads one file of a published skill version from the
// raw file route. It returns the bytes only when the body is exactly size long.
func (c *Client) FetchSkillFileBytes(
	ctx context.Context, workspaceSlug, skillSlug string, version int, path string, size int64,
) ([]byte, error) {
	// Escaped segment by segment: the slashes stay separators, while a '#' or
	// '?' inside a file name must not cut the path short.
	segments := strings.Split(path, "/")
	for i, segment := range segments {
		segments[i] = neturl.PathEscape(segment)
	}
	url := fmt.Sprintf("%s/api/workspaces/%s/skills/%s/versions/%d/files/%s",
		c.baseURL, workspaceSlug, skillSlug, version, strings.Join(segments, "/"))

	// The client's total timeout is sized for small JSON calls and would cut a
	// large file off mid-body, so the download runs under its own deadline on
	// the same transport.
	ctx, cancel := context.WithTimeout(ctx, skillFileFetchTimeout)
	defer cancel()
	withoutTotalTimeout := *c.httpClient
	withoutTotalTimeout.Timeout = 0

	req, err := c.newRequest(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	resp, err := withoutTotalTimeout.Do(req)
	if err != nil {
		return nil, fmt.Errorf("HTTP request failed: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, skillFileErrorBodyMaxBytes))
		return nil, &APIError{StatusCode: resp.StatusCode, Body: string(body)}
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("skill file %q: unexpected HTTP %d", path, resp.StatusCode)
	}

	// One byte beyond the announced size is enough to tell an oversized body
	// from an exact one without ever buffering more than the manifest promised.
	content, err := io.ReadAll(io.LimitReader(resp.Body, size+1))
	if err != nil {
		return nil, fmt.Errorf("reading skill file %q: %w", path, err)
	}
	if int64(len(content)) > size {
		return nil, fmt.Errorf("skill file %q is longer than its announced %d bytes", path, size)
	}
	if int64(len(content)) < size {
		return nil, fmt.Errorf("skill file %q is %d bytes, shorter than its announced %d", path, len(content), size)
	}
	return content, nil
}

// boardSkillsResponse is the envelope GET .../boards/{id}/skills returns.
type boardSkillsResponse struct {
	Skills []AssignmentSkill `json:"skills"`
}

// GetBoardEffectiveSkills returns the skills currently bound to a board. Used
// by loop mode, which has a board but no card assignment to carry the manifest.
func (c *Client) GetBoardEffectiveSkills(
	ctx context.Context, workspaceSlug, boardID string,
) ([]AssignmentSkill, error) {
	url := fmt.Sprintf("%s/api/workspaces/%s/boards/%s/skills", c.baseURL, workspaceSlug, boardID)
	resp, err := jsonGet[boardSkillsResponse](ctx, c, url)
	if err != nil {
		return nil, err
	}
	return resp.Skills, nil
}
