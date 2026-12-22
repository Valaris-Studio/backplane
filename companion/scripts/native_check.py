#!/usr/bin/env python3
# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: MIT

"""Run native Companion probes in isolation and emit only validated aggregate data."""

import contextlib
import hashlib
import json
import math
import os
import platform
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TESTS = {
    "daemon": [
        "TestNativeProfileFixture", "TestNativeProcessSample", "TestNativeDaemonProfile",
        "TestClosedCaptureWindowsStayIdleUntilResume",
        "TestPausedLoopSpacesHistoricalReadsAndResumesImmediately",
        "TestPausedHistoryGoesIdleUntilFallbackOrResume",
        "TestRecentDesktopUsageWaitsForAFileChangeAfterACompleteRead",
        "TestCodexRolloutOutsideTheSessionsDirectoryIsNeverRead",
        "TestTelemetryChecksOnlyPauseSourcesWhileAlreadyPaused",
        "TestGatePressureIsVisibleInLocalHealth", "TestNativePiForkContentKeepsItsHeaderParent",
    ],
    "collector": ["TestFullSizeFirstEventDoesNotHideTheRestOfTheFile"],
    "otlpgate": [
        "TestNativeOTLPWorkload", "TestPrefilterMatchesReviewedBeaconVersion",
        "TestLateHookSurvivesUnattributableTraffic", "TestFilteredSpanStillLinksUsage",
        "TestKnownThreadSurvivesUnlinkedTracePressure", "TestGatePausePrecedesBackpressureAndRetainedEvents",
        "TestUnlinkedTraceCannotCrossPause",
    ],
}
CONTROL = {
    "linux": ["TestListen_LinuxPeerCredAcceptsSameUID", "TestListen_RejectsAPeerWithADifferentUID"],
    "windows": [
        "TestListen_PeerSIDIsThisUser", "TestWindowsPipesSeparateDataDirectoriesOfTheSameUser",
        "TestWindowsPipeClientsNeverReachAnotherDataDirectory",
    ],
}
BENCHMARKS = {
    "daemon": ["BenchmarkDaemonScopeInput"],
    "collector": ["BenchmarkCaughtUpCollector"],
    "otlpgate": ["BenchmarkNativeOTLPActive", "BenchmarkNativeOTLPPaused"],
}
REPEATS = 3


def require_native(goos, arch, system, machine):
    hardware = {"x86_64": "amd64", "amd64": "amd64", "aarch64": "arm64", "arm64": "arm64"}
    if goos not in CONTROL or goos != system.lower() or arch != hardware.get(machine.lower()):
        raise ValueError("require a native Linux or Windows Go toolchain on x64 or ARM64")


def validate_tests(events, required):
    expected = {f"{package}/{name}" for package, names in required.items() for name in names}
    passed = set()
    for event in events:
        package = event.get("Package", "").split("/")[-1]
        name = f"{package}/{event.get('Test', '')}"
        if event["Action"] in {"fail", "skip"}:
            raise ValueError(f"{name} did not pass")
        if event["Action"] == "pass" and name in expected:
            passed.add(name)
    if passed != expected:
        raise ValueError(f"missing native passes: {sorted(expected - passed)}")
    return sorted(passed)


def benchmark_lines(events, required):
    # Go's test2json can emit the name and tab before the measured values.
    # Output events are stream fragments. Reassemble each package separately.
    streams = {package: [] for package in required}
    for event in events:
        package = event.get("Package", "").split("/")[-1]
        if package in streams:
            streams[package].append(event.get("Output", ""))
    for package, chunks in streams.items():
        *lines, tail = "".join(chunks).split("\n")
        if tail:
            raise ValueError(f"truncated benchmark output for {package}")
        for line in lines:
            yield package, line.split()


def benchmarks(events, required, repeats):
    results = {name: [] for names in required.values() for name in names}
    for package, parts in benchmark_lines(events, required):
        if len(parts) < 8:
            continue
        name = re.sub(r"-[0-9]+$", "", parts[0])
        if name not in required.get(package, []):
            continue
        metrics = {unit: float(value) for value, unit in zip(parts[2::2], parts[3::2], strict=True)}
        expected = {"ns/op", "B/op", "allocs/op"}
        if package == "otlpgate":
            expected.add("signals/op")
            if metrics.get("signals/op") != 128:
                raise ValueError("OTLP batch size changed")
        if (int(parts[1]) <= 0 or metrics.keys() != expected or metrics["ns/op"] <= 0
                or any(not math.isfinite(x) or x < 0 for x in metrics.values())):
            raise ValueError(f"invalid benchmark: {name}")
        results[name].append({"iterations": int(parts[1]), **metrics})
    for name, rows in results.items():
        if len(rows) != repeats:
            raise ValueError(f"{name} returned {len(rows)} samples, expected {repeats}")
    return results


def profiles(events):
    rows = []
    for event in events:
        if event.get("Test") != "TestNativeDaemonProfile" or not event.get("Package", "").endswith("/daemon"):
            continue
        _, marker, text = event.get("Output", "").partition("native-profile ")
        if not marker:
            continue
        row = json.loads(text)
        fields = {"seconds", "cpu_core_percent", "resident_bytes", "read_bytes", "written_bytes"}
        if (row.keys() != fields | {"phase"}
                or any(type(row[k]) not in (int, float) or not math.isfinite(row[k]) or row[k] < 0 for k in fields)
                or row["seconds"] < 30 or not row["resident_bytes"]):
            raise ValueError("invalid native sample")
        rows.append(row)
    if [row["phase"] for row in rows] != ["active", "paused"]:
        raise ValueError("incomplete native profile")
    return rows


def stage(dest):
    digest = hashlib.sha256()
    for item in ("companion/go.mod", "companion/go.sum", "companion/internal", "contracts/rich-capture"):
        src = ROOT / item
        for path in sorted(src.rglob("*")) if src.is_dir() else [src]:
            if path.is_symlink():
                raise ValueError("unexpected symlink in native inputs")
            if not path.is_file():
                continue
            rel = path.relative_to(ROOT)
            output = dest / rel
            output.parent.mkdir(exist_ok=True, parents=True)
            shutil.copyfile(path, output)
            digest.update(rel.as_posix().encode() + b"\0" + hashlib.sha256(output.read_bytes()).digest())
    return digest.hexdigest()


@contextlib.contextmanager
def scratch_directory(system):
    if system != "Windows":
        with tempfile.TemporaryDirectory(prefix="cp-") as folder:
            yield folder
        return
    # CPython 3.13's mkdtemp uses a protected OWNER RIGHTS ACL. Companion
    # expects the actual user's SID. Create a fresh profile child with the
    # normal inherited ACL, just like Companion, without changing permissions.
    parent = os.environ.get("LOCALAPPDATA", "")
    if not os.path.isabs(parent):
        raise ValueError("Windows requires an absolute LOCALAPPDATA")
    root = Path(parent) / ("cp-" + secrets.token_hex(6))
    root.mkdir()
    try:
        yield str(root)
    finally:
        shutil.rmtree(root)


def failure_summary(events):
    # Keep a source location and known error class, never the logged values.
    locations = {}
    failures = []
    for event in events:
        key = event.get("Package"), event.get("Test")
        if event["Action"] == "output":
            line = event.get("Output", "")
            location = re.match(r"\s*([a-z0-9_]+_test\.go:[0-9]+):", line)
            if location:
                kind = " unsafe_storage_path" if "unsafe_storage_path" in line else ""
                locations[key] = f" [{location[1]}{kind}]"
        if event["Action"] == "fail":
            failures.append((key[1] or key[0]) + locations.get(key, ""))
    return failures


def execute(dest, env, selected, *flags):
    args = [shutil.which("go"), "test", "-json", "-mod=readonly", "-p=1", "-timeout=4m", *flags,
            *("./internal/" + pkg for pkg in selected)]
    run = subprocess.run(args, cwd=dest / "companion", env=env, stdout=subprocess.PIPE, timeout=600)
    events = [json.loads(line) for line in run.stdout.splitlines()]
    if run.returncode:
        failures = failure_summary(events)
        raise RuntimeError(f"native Go command failed ({run.returncode}): {failures}")
    return events


def selector(groups):
    return "^(" + "|".join(name for names in groups.values() for name in names) + ")$"


def go_environment(folder):
    env = {key: os.environ[key] for key in ("PATH", "SystemRoot", "ComSpec", "PATHEXT") if key in os.environ}
    env.update({key: folder for key in ("TMPDIR", "TEMP", "TMP", "HOME", "USERPROFILE", "LOCALAPPDATA", "APPDATA")})
    env.update(GOMAXPROCS="2", CGO_ENABLED="0", GOENV="off", GOWORK="off", GOTOOLCHAIN="local",
               GOTELEMETRY="off", COMPANION_NATIVE_PROFILE="1")
    return env


def main():
    with scratch_directory(platform.system()) as folder:
        dest = Path(folder).resolve()
        if any((d / ".git").exists() for d in (dest, *dest.parents)):
            raise ValueError("temporary copy must be outside a Git checkout")
        inputs = stage(dest)
        env = go_environment(folder)
        # Resolve only the host Go caches before switching to the disposable home.
        lookup = dict(env)
        for key in ("HOME", "USERPROFILE", "LOCALAPPDATA", "GOMODCACHE", "GOCACHE", "GOPATH", "XDG_CACHE_HOME"):
            if key in os.environ:
                lookup[key] = os.environ[key]
        info = json.loads(subprocess.check_output(
            [shutil.which("go"), "env", "-json", "GOOS", "GOARCH", "GOHOSTOS", "GOHOSTARCH",
             "GOVERSION", "GOMODCACHE", "GOCACHE"], cwd=dest / "companion", env=lookup))
        goos, arch = info["GOOS"], info["GOARCH"]
        for prefix in ("GO", "GOHOST"):
            require_native(info[prefix + "OS"], info[prefix + "ARCH"], platform.system(), platform.machine())
        env.update(GOCACHE=info["GOCACHE"], GOMODCACHE=info["GOMODCACHE"])
        tests = {**TESTS, "control": CONTROL[goos]}
        if goos == "windows":
            tests["store"] = ["TestEnsurePrivateDir_WindowsAcceptsTheProfileDefault",
                              "TestEnsurePrivateDir_WindowsRejectsAnInheritedEveryoneGrant"]
        events = execute(dest, env, tests, "-count=1", "-run", selector(tests))
        passed = validate_tests(events, tests)
        windows = profiles(events)
        measured = execute(dest, env, BENCHMARKS, "-run=^$", "-bench", selector(BENCHMARKS),
                           "-benchmem", "-benchtime=1s", f"-count={REPEATS}")
        print(json.dumps({"os": goos, "arch": arch, "go": info["GOVERSION"], "kernel": platform.release(),
                          "inputs_sha256": inputs, "passed": passed, "daemon": windows,
                          "benchmarks": benchmarks(measured, BENCHMARKS, REPEATS)}, indent=2))


if __name__ == "__main__":
    main()
