# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""`SMOKE_SKIP=frontend` skips nothing (the check is `frontend-build`); the
driver must say so instead of running the check the operator meant to skip."""

import io
import os
import sys
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _smoke_loader_for_td1 import load_smoke  # noqa: E402


def run_with_skip(skip_value: str) -> tuple[int, list[str]]:
    smoke = load_smoke()
    checks = [
        ("migrations", lambda: smoke.CheckResult("migrations", True)),
        ("frontend-build", lambda: smoke.CheckResult("frontend-build", True)),
    ]
    printed = io.StringIO()
    with mock.patch.dict(os.environ, {"SMOKE_SKIP": skip_value}), redirect_stdout(printed):
        exit_code = smoke.run_checks(checks)
    return exit_code, printed.getvalue().splitlines()


class SmokeSkipUnknownNameTest(unittest.TestCase):
    def test_a_skip_name_matching_no_check_is_warned_about(self):
        exit_code, lines = run_with_skip("migrations,frontend")

        warnings = [line for line in lines if line.startswith("[WARN]")]
        self.assertEqual(len(warnings), 1, lines)
        self.assertIn("SMOKE_SKIP", warnings[0])
        self.assertTrue(warnings[0].rstrip().endswith(": frontend"), warnings[0])
        self.assertEqual(exit_code, 0)

    def test_the_warning_comes_before_any_check_runs(self):
        _, lines = run_with_skip("frontend")

        self.assertTrue(lines[0].startswith("[WARN]"), lines)

    def test_several_unknown_names_are_listed_sorted_on_one_line(self):
        _, lines = run_with_skip("zeta, frontend")

        warnings = [line for line in lines if line.startswith("[WARN]")]
        self.assertEqual(len(warnings), 1, lines)
        self.assertTrue(warnings[0].rstrip().endswith(": frontend, zeta"), warnings[0])

    def test_known_names_are_skipped_without_a_warning(self):
        exit_code, lines = run_with_skip("migrations")

        self.assertEqual([line for line in lines if line.startswith("[WARN]")], [])
        self.assertIn("[SKIP] migrations", lines)
        self.assertEqual(exit_code, 0)


if __name__ == "__main__":
    unittest.main()
