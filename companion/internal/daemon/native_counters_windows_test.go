// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: MIT

package daemon

import (
	"testing"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

// PROCESS_MEMORY_COUNTERS uses pointer-sized byte counts after the first two DWORDs.
type processMemoryCounters struct {
	size, pageFaultCount           uint32
	peakWorkingSet, workingSet     uintptr
	peakPagedPool, pagedPool       uintptr
	peakNonPagedPool, nonPagedPool uintptr
	pagefile, peakPagefile         uintptr
}

var (
	kernel32         = windows.NewLazySystemDLL("kernel32.dll")
	getProcessIO     = kernel32.NewProc("GetProcessIoCounters")
	getProcessMemory = kernel32.NewProc("K32GetProcessMemoryInfo")
)

func nativeProcessSample(t *testing.T) processSample {
	t.Helper()
	process := windows.CurrentProcess()
	var created, exited, kernel, user windows.Filetime
	if err := windows.GetProcessTimes(process, &created, &exited, &kernel, &user); err != nil {
		t.Fatal(err)
	}
	// These FILETIMEs are durations. Filetime.Nanoseconds would subtract the Unix epoch.
	elapsed := func(ft windows.Filetime) time.Duration {
		return time.Duration(uint64(ft.HighDateTime)<<32|uint64(ft.LowDateTime)) * 100
	}
	for _, proc := range []*windows.LazyProc{getProcessIO, getProcessMemory} {
		if err := proc.Find(); err != nil {
			t.Fatal(err)
		}
	}
	var io windows.IO_COUNTERS
	if ok, _, err := getProcessIO.Call(uintptr(process), uintptr(unsafe.Pointer(&io))); ok == 0 {
		t.Fatalf("GetProcessIoCounters: %v", err)
	}
	var mem processMemoryCounters
	mem.size = uint32(unsafe.Sizeof(mem))
	if ok, _, err := getProcessMemory.Call(uintptr(process), uintptr(unsafe.Pointer(&mem)), uintptr(mem.size)); ok == 0 {
		t.Fatalf("GetProcessMemoryInfo: %v", err)
	}
	return processSample{
		cpu:     elapsed(kernel) + elapsed(user),
		read:    io.ReadTransferCount,
		written: io.WriteTransferCount,
		rss:     uint64(mem.workingSet),
	}
}
