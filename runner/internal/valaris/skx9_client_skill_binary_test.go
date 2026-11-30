// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package valaris

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

// SKX-9: a skill version may carry binary files. The runner asks for the
// version with `binary=manifest`, which lists each binary by digest and size
// without its bytes, and downloads the bytes one file at a time from the raw
// file route. A request without the parameter is how the backend tells an old
// client apart, and it answers that one 409 instead of serving text-only
// content that would materialize as empty files.

// NUL plus byte sequences that are not UTF-8: the two properties that make the
// backend store a file as a blob.
var skx9ClientBinaryBytes = []byte{0x00, 0xff, 0xfe, 'B', 'P', 0x00, 0xc3, 0x28, 0x80}

func skx9ClientDigest(payload []byte) string {
	sum := sha256.Sum256(payload)
	return hex.EncodeToString(sum[:])
}

func skx9FetchClientBinary(t *testing.T, client *Client, size int64) ([]byte, error) {
	t.Helper()
	return client.FetchSkillFileBytes(context.Background(), "default", "fonts", 4, "assets/glyphs.bin", size)
}

// --- version detail ----------------------------------------------------------

func TestFetchSkillVersionFiles_RequestsBinaryFilesAsManifest(t *testing.T) {
	var gotPath, gotBinaryParam string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		gotBinaryParam = r.URL.Query().Get("binary")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"version": 4, "content_hash": "hash-9",
			"files": []map[string]any{{"path": "SKILL.md", "content": "# Fonts\n", "binary": false}},
		})
	}))
	defer server.Close()

	client := NewClient(server.URL, "vlr_test")
	if _, err := client.FetchSkillVersionFiles(context.Background(), "default", "fonts", 4); err != nil {
		t.Fatalf("FetchSkillVersionFiles: %v", err)
	}

	if want := "/api/workspaces/default/skills/fonts/versions/4"; gotPath != want {
		t.Errorf("request path = %q, want %q (the query must not leak into the path)", gotPath, want)
	}
	if gotBinaryParam != "manifest" {
		t.Errorf("query binary = %q, want %q: bytes travel on the raw file route, never inline", gotBinaryParam, "manifest")
	}
}

func TestFetchSkillVersionFiles_DecodesBinaryManifestEntry(t *testing.T) {
	digest := skx9ClientDigest(skx9ClientBinaryBytes)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"version": 2, "content_hash": "hash-fonts",
			"files": []map[string]any{
				{
					"path": "SKILL.md", "content": "# Fonts\n", "binary": false,
					"content_base64": nil, "sha256": skx9ClientDigest([]byte("# Fonts\n")), "size": 8,
				},
				{
					"path": "assets/glyphs.bin", "content": nil, "binary": true, "executable": true,
					"content_base64": nil, "sha256": digest, "size": len(skx9ClientBinaryBytes),
				},
			},
		})
	}))
	defer server.Close()

	client := NewClient(server.URL, "vlr_test")
	version, err := client.FetchSkillVersionFiles(context.Background(), "default", "fonts", 2)
	if err != nil {
		t.Fatalf("FetchSkillVersionFiles: %v", err)
	}
	if len(version.Files) != 2 {
		t.Fatalf("Files length = %d, want 2", len(version.Files))
	}

	text := version.Files[0]
	if text.Binary || text.Content != "# Fonts\n" {
		t.Errorf("text entry = %+v, want Binary false and content intact", text)
	}
	if text.Size != 8 {
		t.Errorf("text Size = %d, want 8", text.Size)
	}

	binary := version.Files[1]
	if !binary.Binary {
		t.Error("binary entry decoded with Binary = false")
	}
	if binary.SHA256 != digest {
		t.Errorf("SHA256 = %q, want %q", binary.SHA256, digest)
	}
	var wantSize int64 = int64(len(skx9ClientBinaryBytes))
	if binary.Size != wantSize {
		t.Errorf("Size = %d, want %d", binary.Size, wantSize)
	}
	if binary.Content != "" {
		t.Errorf("Content = %q, want empty for a null wire content", binary.Content)
	}
	if !binary.Executable || binary.Path != "assets/glyphs.bin" {
		t.Errorf("binary entry = %+v, want path and executable flag carried through", binary)
	}
}

func TestFetchSkillVersionFiles_NewerClientRefusalSurfacesAsAPIError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusConflict)
		_, _ = w.Write([]byte(`{"detail":"This skill version has binary files; update the Backplane runner.","error_code":"binary_files_need_newer_client"}`))
	}))
	defer server.Close()

	client := NewClient(server.URL, "vlr_test")
	version, err := client.FetchSkillVersionFiles(context.Background(), "default", "fonts", 2)
	if err == nil {
		t.Fatalf("FetchSkillVersionFiles returned %+v for a 409, want an error", version)
	}
	if version != nil {
		t.Errorf("version = %+v, want nil alongside the error", version)
	}

	var apiErr *APIError
	if !errors.As(err, &apiErr) {
		t.Fatalf("error = %T (%v), want an *APIError the caller can inspect", err, err)
	}
	if apiErr.StatusCode != http.StatusConflict {
		t.Errorf("StatusCode = %d, want 409", apiErr.StatusCode)
	}
	if got := apiErr.ErrorCode(); got != "binary_files_need_newer_client" {
		t.Errorf("ErrorCode = %q, want binary_files_need_newer_client", got)
	}
}

// --- one file's bytes --------------------------------------------------------

func TestFetchSkillFileBytes_ReturnsTheServedBytes(t *testing.T) {
	var gotMethod, gotRequestURI, gotAuthorization string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotMethod, gotRequestURI, gotAuthorization = r.Method, r.RequestURI, r.Header.Get("Authorization")
		w.Header().Set("Content-Type", "application/octet-stream")
		_, _ = w.Write(skx9ClientBinaryBytes)
	}))
	defer server.Close()

	got, err := skx9FetchClientBinary(t, NewClient(server.URL, "vlr_test"), int64(len(skx9ClientBinaryBytes)))
	if err != nil {
		t.Fatalf("FetchSkillFileBytes: %v", err)
	}
	if !bytes.Equal(got, skx9ClientBinaryBytes) {
		t.Errorf("bytes = % x, want % x", got, skx9ClientBinaryBytes)
	}
	if gotMethod != http.MethodGet {
		t.Errorf("method = %s, want GET", gotMethod)
	}
	if want := "/api/workspaces/default/skills/fonts/versions/4/files/assets/glyphs.bin"; gotRequestURI != want {
		t.Errorf("request target = %q, want %q", gotRequestURI, want)
	}
	if gotAuthorization != "Bearer vlr_test" {
		t.Errorf("Authorization = %q, want the API key like every other call", gotAuthorization)
	}
}

func TestFetchSkillFileBytes_EscapesThePathSegmentBySegment(t *testing.T) {
	var gotRequestURI, gotDecodedPath string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotRequestURI, gotDecodedPath = r.RequestURI, r.URL.Path
		_, _ = w.Write(skx9ClientBinaryBytes)
	}))
	defer server.Close()

	client := NewClient(server.URL, "vlr_test")
	_, err := client.FetchSkillFileBytes(context.Background(), "default", "fonts", 4,
		"assets/display fonts/Bold #1.bin", int64(len(skx9ClientBinaryBytes)))
	if err != nil {
		t.Fatalf("FetchSkillFileBytes: %v", err)
	}

	// The slashes stay separators; an unescaped '#' would cut the path short
	// as a fragment and fetch another file.
	const prefix = "/api/workspaces/default/skills/fonts/versions/4/files/"
	if want := prefix + "assets/display%20fonts/Bold%20%231.bin"; gotRequestURI != want {
		t.Errorf("request target = %q, want %q", gotRequestURI, want)
	}
	if want := prefix + "assets/display fonts/Bold #1.bin"; gotDecodedPath != want {
		t.Errorf("path the server resolves = %q, want %q", gotDecodedPath, want)
	}
}

func TestFetchSkillFileBytes_FailsWhenTheBodyIsNotExactlyTheAnnouncedSize(t *testing.T) {
	cases := []struct {
		name   string
		served []byte
	}{
		{"one byte more than announced", append(append([]byte{}, skx9ClientBinaryBytes...), 0x00)},
		{"many bytes more than announced", bytes.Repeat(skx9ClientBinaryBytes, 4096)},
		{"one byte fewer than announced", skx9ClientBinaryBytes[:len(skx9ClientBinaryBytes)-1]},
		{"empty body", nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				_, _ = w.Write(tc.served)
			}))
			defer server.Close()

			got, err := skx9FetchClientBinary(t, NewClient(server.URL, "vlr_test"), int64(len(skx9ClientBinaryBytes)))
			if err == nil {
				t.Fatalf("FetchSkillFileBytes returned %d bytes for a body of %d against an announced size of %d, want an error",
					len(got), len(tc.served), len(skx9ClientBinaryBytes))
			}
			if got != nil {
				t.Errorf("bytes = % x, want nil alongside the error", got)
			}
		})
	}
}

// skx9OversizedBody serves far more than any announced size and counts what
// was taken from it. It does end, so a reader without a limit fails this test
// instead of exhausting memory.
type skx9OversizedBody struct{ read atomic.Int64 }

const skx9OversizedBodyLength int64 = 1 << 20

func (b *skx9OversizedBody) Read(p []byte) (int, error) {
	remaining := skx9OversizedBodyLength - b.read.Load()
	if remaining <= 0 {
		return 0, io.EOF
	}
	if int64(len(p)) > remaining {
		p = p[:remaining]
	}
	for i := range p {
		p[i] = 0xAB
	}
	b.read.Add(int64(len(p)))
	return len(p), nil
}

func (b *skx9OversizedBody) Close() error { return nil }

type skx9RoundTripper func(*http.Request) (*http.Response, error)

func (f skx9RoundTripper) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestFetchSkillFileBytes_ReadsAtMostOneByteBeyondTheAnnouncedSize(t *testing.T) {
	const announcedSize int64 = 1024
	body := &skx9OversizedBody{}
	// The transport is the caller's (proxy, TLS roots), so the raw fetch must
	// go through it whatever deadline it applies.
	client := NewClientWithHTTP("http://backplane.invalid", "vlr_test", &http.Client{
		Timeout: 5 * time.Second,
		Transport: skx9RoundTripper(func(r *http.Request) (*http.Response, error) {
			return &http.Response{
				StatusCode: http.StatusOK, Status: "200 OK", Proto: "HTTP/1.1", ProtoMajor: 1, ProtoMinor: 1,
				Header: http.Header{}, Body: body, ContentLength: -1, Request: r,
			}, nil
		}),
	})

	got, err := skx9FetchClientBinary(t, client, announcedSize)
	if err == nil {
		t.Fatalf("FetchSkillFileBytes returned %d bytes from a body far beyond the announced size, want an error", len(got))
	}
	if read := body.read.Load(); read > announcedSize+1 {
		t.Errorf("read %d bytes of the body, want at most the announced size plus one (%d)", read, announcedSize+1)
	}
	if read := body.read.Load(); read == 0 {
		t.Error("the body was never read: the request did not go through the client's transport")
	}
}

func TestFetchSkillFileBytes_NonOKStatusFails(t *testing.T) {
	cases := []struct {
		name   string
		status int
		// wantAPIError: an error status is inspectable like on every other call.
		wantAPIError bool
	}{
		{"file not found", http.StatusNotFound, true},
		{"backend error", http.StatusInternalServerError, true},
		{"bad gateway", http.StatusBadGateway, true},
		{"partial content", http.StatusPartialContent, false},
		{"no content", http.StatusNoContent, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(tc.status)
				if tc.status != http.StatusNoContent {
					// Exactly the announced size, so only the status can refuse it.
					_, _ = w.Write(skx9ClientBinaryBytes)
				}
			}))
			defer server.Close()

			got, err := skx9FetchClientBinary(t, NewClient(server.URL, "vlr_test"), int64(len(skx9ClientBinaryBytes)))
			if err == nil {
				t.Fatalf("FetchSkillFileBytes returned %d bytes for HTTP %d, want an error", len(got), tc.status)
			}
			if got != nil {
				t.Errorf("bytes = % x, want nil alongside the error", got)
			}
			if !tc.wantAPIError {
				return
			}
			var apiErr *APIError
			if !errors.As(err, &apiErr) {
				t.Fatalf("error = %T (%v), want an *APIError carrying the status", err, err)
			}
			if apiErr.StatusCode != tc.status {
				t.Errorf("StatusCode = %d, want %d", apiErr.StatusCode, tc.status)
			}
		})
	}
}

func TestFetchSkillFileBytes_IsNotBoundByTheClientTimeout(t *testing.T) {
	const clientTimeout = 150 * time.Millisecond
	const bodyDelay = 4 * clientTimeout
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		w.(http.Flusher).Flush()
		select {
		case <-time.After(bodyDelay):
		case <-r.Context().Done():
			return
		}
		_, _ = w.Write(skx9ClientBinaryBytes)
	}))
	defer server.Close()
	client := NewClientWithHTTP(server.URL, "vlr_test", &http.Client{Timeout: clientTimeout})

	// The control: the JSON calls do keep the client's total timeout.
	if _, err := client.FetchSkillVersionFiles(context.Background(), "default", "fonts", 4); err == nil {
		t.Fatal("control failed: a JSON call outlived the client timeout, so this test proves nothing")
	}

	got, err := skx9FetchClientBinary(t, client, int64(len(skx9ClientBinaryBytes)))
	if err != nil {
		t.Fatalf("FetchSkillFileBytes failed on a body slower than the client's %s timeout: %v", clientTimeout, err)
	}
	if !bytes.Equal(got, skx9ClientBinaryBytes) {
		t.Errorf("bytes = % x, want % x", got, skx9ClientBinaryBytes)
	}
}

func TestFetchSkillFileBytes_StopsWhenTheCallerCancels(t *testing.T) {
	released := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		w.(http.Flusher).Flush()
		select {
		case <-r.Context().Done():
		case <-released:
		}
	}))
	defer server.Close()
	defer close(released)

	ctx, cancel := context.WithTimeout(context.Background(), 150*time.Millisecond)
	defer cancel()
	client := NewClient(server.URL, "vlr_test")

	started := time.Now()
	_, err := client.FetchSkillFileBytes(ctx, "default", "fonts", 4, "assets/glyphs.bin", int64(len(skx9ClientBinaryBytes)))
	if err == nil {
		t.Fatal("FetchSkillFileBytes succeeded although the caller's context expired mid-body")
	}
	if waited := time.Since(started); waited > 5*time.Second {
		t.Errorf("returned after %s, want it to stop with the caller's context", waited)
	}
}
