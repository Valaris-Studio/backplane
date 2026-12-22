// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package daemon

import (
	"fmt"
	"os"
	"testing"
	"time"

	"golang.org/x/sys/unix"
)

func nativeProcessSample(t *testing.T) processSample {
	t.Helper()
	var usage unix.Rusage
	if err := unix.Getrusage(unix.RUSAGE_SELF, &usage); err != nil {
		t.Fatal(err)
	}
	io, err := os.ReadFile("/proc/self/io")
	if err != nil {
		t.Fatal(err)
	}
	var read, written uint64
	if _, err := fmt.Sscanf(string(io), "rchar: %d\nwchar: %d", &read, &written); err != nil {
		t.Fatalf("/proc/self/io logical byte counts: %v", err)
	}
	statm, err := os.ReadFile("/proc/self/statm")
	if err != nil {
		t.Fatal(err)
	}
	var totalPages, residentPages uint64
	if _, err := fmt.Sscan(string(statm), &totalPages, &residentPages); err != nil {
		t.Fatalf("/proc/self/statm resident pages: %v", err)
	}
	return processSample{
		cpu:     time.Duration(usage.Utime.Nano() + usage.Stime.Nano()),
		read:    read,
		written: written,
		rss:     residentPages * uint64(os.Getpagesize()),
	}
}
