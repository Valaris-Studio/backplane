// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package collector

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestFullSizeFirstEventDoesNotHideTheRestOfTheFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "runtime.jsonl")
	// Beacon accepts 65536 bytes of JSON before appending a newline.
	first := `{"text":"` + strings.Repeat("x", 65536-len(`{"text":""}`)) + `"}`
	if err := os.WriteFile(path, []byte(first), 0600); err != nil {
		t.Fatal(err)
	}
	cursor := filepath.Join(dir, "tail.json")
	reader := NewTailer(path, cursor)
	if len(tailAll(t, reader)) != 0 {
		t.Fatal("partial first record read")
	}
	appendFile(t, path, "\n{}\n")
	backlog, err := reader.Backlog()
	if err != nil || backlog != int64(len(first)+4) {
		t.Fatalf("backlog=%d err=%v", backlog, err)
	}
	got := tailAll(t, reader)
	if len(got) != 2 || got[0].text != first || got[1].text != "{}" || got[1].offset != int64(len(first)+1) {
		t.Fatalf("read %d records", len(got))
	}
	hash := sha256.Sum256([]byte(first + "\n"))
	pos, err := reader.load()
	if err != nil || pos.Signature != hex.EncodeToString(hash[:16]) {
		t.Fatal("first-line identity changed")
	}
	if len(tailAll(t, NewTailer(path, cursor))) != 0 {
		t.Fatal("duplicated on restart")
	}
}

func BenchmarkCaughtUpCollector(b *testing.B) {
	dir := b.TempDir()
	path := filepath.Join(dir, "runtime.jsonl")
	if err := os.WriteFile(path, []byte(strings.Repeat("{\"event\":1}\n", 12000)), 0600); err != nil {
		b.Fatal(err)
	}
	reader := NewTailer(path, filepath.Join(dir, "tail.json"))
	for {
		if err := reader.Next(func([]byte, Position) error { return nil }); err != nil {
			b.Fatal(err)
		}
		pending, err := reader.Backlog()
		if err != nil {
			b.Fatal(err)
		}
		if pending == 0 {
			break
		}
	}
	b.ReportAllocs()
	b.ResetTimer()
	for b.Loop() {
		if err := reader.Next(func([]byte, Position) error { b.Fatal("not idle"); return nil }); err != nil {
			b.Fatal(err)
		}
		if n, err := reader.Backlog(); err != nil || n != 0 {
			b.Fatalf("backlog %d, %v", n, err)
		}
	}
}
