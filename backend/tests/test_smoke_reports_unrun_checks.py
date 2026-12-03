# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The driver stops at the first failure. The operator must still see which
checks were never exercised, or a red smoke reads as "only this one is broken"."""

import io
import os
import sys
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _smoke_loader_for_td1 import load_smoke  # noqa: E402


class SmokeReportsUnrunChecksTest(unittest.TestCase):
    def run_checks(self, outcomes: list[tuple[str, bool]], skip_value: str = "") -> tuple[int, list[str], list[str]]:
        smoke = load_smoke()
        called: list[str] = []

        def check(name: str, passed: bool):
            def run():
                called.append(name)
                return smoke.CheckResult(name, passed, "detail")
            return run

        printed = io.StringIO()
        with mock.patch.dict(os.environ, {"SMOKE_SKIP": skip_value}), redirect_stdout(printed):
            exit_code = smoke.run_checks([(name, check(name, passed)) for name, passed in outcomes])
        return exit_code, printed.getvalue().splitlines(), called

    def test_checks_after_the_first_failure_are_listed_as_not_run(self):
        exit_code, lines, called = self.run_checks(
            [("first", True), ("second", False), ("third", True), ("fourth", True)]
        )

        self.assertEqual(exit_code, 1)
        self.assertEqual(called, ["first", "second"])
        self.assertEqual(lines[-2:], ["[NOT RUN] third", "[NOT RUN] fourth"])

    def test_a_skipped_check_after_the_failure_stays_a_skip(self):
        _, lines, called = self.run_checks(
            [("first", False), ("second", True), ("third", True)], skip_value="second"
        )

        self.assertEqual(called, ["first"])
        self.assertEqual(lines[-2:], ["[SKIP] second", "[NOT RUN] third"])

    def test_a_green_run_lists_nothing_as_not_run(self):
        exit_code, lines, called = self.run_checks([("first", True), ("second", True)])

        self.assertEqual(exit_code, 0)
        self.assertEqual(called, ["first", "second"])
        self.assertEqual([line for line in lines if "NOT RUN" in line], [])

    def test_a_failure_in_the_last_check_lists_nothing_as_not_run(self):
        exit_code, lines, _ = self.run_checks([("first", True), ("second", False)])

        self.assertEqual(exit_code, 1)
        self.assertEqual([line for line in lines if "NOT RUN" in line], [])


if __name__ == "__main__":
    unittest.main()
