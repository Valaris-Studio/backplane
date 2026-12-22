# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: MIT

import json
import os
import tempfile
from unittest import mock
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import native_check as check  # noqa: E402


class NativeCheckTests(unittest.TestCase):
    def test_windows_uses_profile_storage_instead_of_shared_temp(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.dict(os.environ, {"LOCALAPPDATA": folder}):
            with mock.patch.object(check.tempfile, "TemporaryDirectory", side_effect=AssertionError):
                with self.assertRaisesRegex(RuntimeError, "stop"):
                    with check.scratch_directory("Windows") as root:
                        self.assertEqual(Path(root).parent, Path(folder))
                        self.assertTrue(Path(root).is_dir())
                        raise RuntimeError("stop")
                self.assertFalse(Path(root).exists())
        for invalid in ("", "relative"):
            with mock.patch.dict(os.environ, {"LOCALAPPDATA": invalid}), self.assertRaises(ValueError):
                with check.scratch_directory("Windows"):
                    self.fail("expected a private Windows profile")

    def test_diagnostics_never_echo_go_output_or_user_paths(self):
        events = [
            {"Test": "TestOne", "Action": "output",
             "Output": "    foo_test.go:59: unsafe_storage_path: directory grants secret access (inherited)\n"},
            {"Test": "TestOne", "Action": "fail"},
            {"Test": "TestTwo", "Action": "output", "Output": "    fixture_test.go:7: private/path\n"},
            {"Test": "TestTwo", "Action": "fail"},
        ]
        self.assertEqual(check.failure_summary(events), [
            "TestOne [foo_test.go:59 unsafe_storage_path]", "TestTwo [fixture_test.go:7]",
        ])

    def test_go_environment_does_not_inherit_a_target_or_real_capture_settings(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.dict(os.environ, {
                "GOWORK": "work", "GOTOOLCHAIN": "auto", "GOENV": "custom", "GOOS": "windows",
                "BACKPLANE_COMPANION_HOME": "owner", "RICH_SEAM_API_KEY": "dummy", "GOFLAGS": "-race"}):
            env = check.go_environment(folder)
            for key in ("GOOS", "GOFLAGS", "RICH_SEAM_API_KEY", "BACKPLANE_COMPANION_HOME"):
                self.assertNotIn(key, env)
            self.assertEqual(env["GOTELEMETRY"], "off")
            self.assertEqual(env["GOTOOLCHAIN"], "local")
            self.assertEqual(env["GOENV"], "off")
            self.assertEqual(env["GOWORK"], "off")
            self.assertEqual(env["HOME"], folder)
            self.assertEqual(env["USERPROFILE"], folder)

    def test_wrong_os_or_cross_compile_cannot_claim_native_evidence(self):
        check.require_native("windows", "amd64", "Windows", "AMD64")
        check.require_native("linux", "arm64", "Linux", "aarch64")
        for os_name, arch in [("windows", "amd64"), ("linux", "arm64")]:
            with self.assertRaises(ValueError):
                check.require_native(os_name, arch, "Linux", "x86_64")

    def test_missing_skipped_or_wrong_package_is_not_a_pass(self):
        event = {"Action": "pass", "Package": "project/internal/control", "Test": "TestPipe"}
        required = {"control": ["TestPipe"]}
        self.assertEqual(check.validate_tests([event], required), ["control/TestPipe"])
        for events in ([], [dict(event, Action="skip")], [dict(event, Package="project/internal/daemon")],
                       [event, dict(event, Test="TestPipe/nested", Action="skip")]):
            with self.assertRaises(ValueError):
                check.validate_tests(events, required)

    def test_benchmark_output_fragments_are_joined_only_within_their_package(self):
        name = "BenchmarkNativeOTLPPaused"
        required = {"otlpgate": [name]}
        prefix = {"Package": "project/internal/otlpgate", "Test": name, "Output": name + "-2  \t"}
        tail = {"Package": prefix["Package"], "Output": " 20  3200 ns/op 128.0 signals/op 420 B/op 6 allocs/op\n"}
        other = dict(tail, Package="project/internal/daemon")
        rows = check.benchmarks([prefix, other, tail], required, 1)
        self.assertEqual(rows[name][0]["ns/op"], 3200)
        for events in ([prefix, other], [tail], [prefix], [prefix, dict(tail, Output=tail["Output"][:-1])]):
            with self.assertRaises(ValueError):
                check.benchmarks(events, required, 1)

    def test_benchmark_repeats_can_omit_the_test_name_in_go_json(self):
        line = "BenchmarkNativeOTLPActive-2  20  3200 ns/op 128.0 signals/op 420 B/op 6 allocs/op\n"
        event = {"Action": "output", "Package": "project/internal/otlpgate", "Output": line}
        result = check.benchmarks([dict(event, Test="BenchmarkNativeOTLPActive"), event],
                                  {"otlpgate": ["BenchmarkNativeOTLPActive"]}, 2)
        self.assertEqual(result["BenchmarkNativeOTLPActive"][1]["ns/op"], 3200)
        for invalid in [line.replace("ns/op", "ms/op"), line.replace("3200", "NaN"), line.replace("128.0", "127")]:
            with self.assertRaises(ValueError):
                check.benchmarks([dict(event, Output=invalid)], {"otlpgate": ["BenchmarkNativeOTLPActive"]}, 1)
        with self.assertRaises(ValueError):
            check.benchmarks([event], {"otlpgate": ["BenchmarkNativeOTLPActive"]}, 2)

    def test_profile_requires_two_complete_finite_windows_without_extra_fields(self):
        def sample(phase, **overrides):
            data = dict(phase=phase, seconds=30.2, cpu_core_percent=0.24, read_bytes=34,
                        written_bytes=0, resident_bytes=2048)
            data.update(overrides)
            return {"Test": "TestNativeDaemonProfile", "Action": "output", "Package": "project/internal/daemon",
                    "Output": "    native_profile_test.go:22: native-profile " + json.dumps(data)}
        active, paused = sample("active"), sample("paused")
        self.assertEqual(check.profiles([active, paused])[1]["written_bytes"], 0)
        for events in ([active], [paused, paused], [active, sample("paused", seconds=1)],
                       [active, sample("paused", path="sensitive")],
                       [active, sample("paused", cpu_core_percent=float("nan"))]):
            with self.assertRaises(ValueError):
                check.profiles(events)


if __name__ == "__main__":
    unittest.main()
