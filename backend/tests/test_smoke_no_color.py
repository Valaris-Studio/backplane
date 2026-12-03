# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""NO_COLOR (https://no-color.org): any non-empty value turns colour off,
even on a terminal. An empty value is the same as unset."""

import io
import os
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _smoke_loader_for_td1 import load_smoke  # noqa: E402

ESCAPE = "\033"


class Terminal(io.StringIO):
    def isatty(self) -> bool:
        return True


def pass_and_fail_lines(environment: dict[str, str], stdout: io.StringIO) -> tuple[str, str]:
    without_no_color = {name: value for name, value in os.environ.items() if name != "NO_COLOR"}
    with mock.patch.dict(os.environ, {**without_no_color, **environment}, clear=True), \
            mock.patch.object(sys, "stdout", stdout):
        smoke = load_smoke()
        return (
            smoke.CheckResult("x", True, "fine").format_line(),
            smoke.CheckResult("y", False, "broken").format_line(),
        )


class SmokeNoColorTest(unittest.TestCase):
    def test_a_terminal_gets_colour_by_default(self):
        passed, failed = pass_and_fail_lines({}, Terminal())

        self.assertIn("\033[32m[PASS]\033[0m", passed)
        self.assertIn("\033[31m[FAIL]\033[0m", failed)

    def test_no_color_turns_colour_off_on_a_terminal(self):
        passed, failed = pass_and_fail_lines({"NO_COLOR": "1"}, Terminal())

        self.assertNotIn(ESCAPE, passed + failed)
        self.assertEqual(passed, "[PASS] x — fine")
        self.assertEqual(failed, "[FAIL] y — broken")

    def test_an_empty_no_color_is_the_same_as_unset(self):
        passed, _ = pass_and_fail_lines({"NO_COLOR": ""}, Terminal())

        self.assertIn("\033[32m[PASS]\033[0m", passed)

    def test_output_that_is_not_a_terminal_stays_plain(self):
        passed, failed = pass_and_fail_lines({}, io.StringIO())

        self.assertNotIn(ESCAPE, passed + failed)


if __name__ == "__main__":
    unittest.main()
