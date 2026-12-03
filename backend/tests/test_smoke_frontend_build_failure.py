# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""What `make smoke` shows when the frontend build fails.

Standard library only, so it also runs where the backend's dependencies are
not installed: `python3 -B -m unittest -v backend/tests/test_smoke_frontend_build_failure.py`.
"""
from __future__ import annotations

import importlib.util
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

SMOKE_SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "smoke.py"

# `pnpm build` is `tsc -b && vite build`. tsc reports type errors on stdout;
# on stderr pnpm adds only its generic lifecycle line.
TSC_ERROR = "src/pages/Board.tsx(12,7): error TS2322: Type 'string' is not assignable to type 'number'."
PNPM_LIFECYCLE = "ELIFECYCLE Command failed with exit code 2."
VITE_ERROR = "error during build:\nRollupError: Could not resolve './missing' from src/main.tsx"


def load_smoke():
    spec = importlib.util.spec_from_file_location("smoke_frontend_build_under_test", SMOKE_SCRIPT)
    module = importlib.util.module_from_spec(spec)
    # The script's dataclasses resolve their annotations through sys.modules.
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


class FrontendBuildFailureDetailsTest(unittest.TestCase):
    def failed_build(self, stdout: str, stderr: str):
        smoke = load_smoke()
        self.addCleanup(sys.modules.pop, smoke.__name__, None)
        with tempfile.TemporaryDirectory() as folder:
            frontend = Path(folder)
            (frontend / "package.json").write_text("{}", encoding="utf-8")
            failed = subprocess.CompletedProcess(["pnpm", "build"], 2, stdout=stdout, stderr=stderr)
            with mock.patch.object(smoke, "FRONTEND_DIR", frontend), \
                    mock.patch.object(smoke.shutil, "which", return_value="/usr/bin/pnpm"), \
                    mock.patch.object(smoke.subprocess, "run", return_value=failed):
                return smoke.check_frontend_build()

    def test_check_frontend_build_type_error_names_the_broken_file(self):
        result = self.failed_build(stdout=TSC_ERROR + "\n", stderr=PNPM_LIFECYCLE + "\n")
        self.assertFalse(result.passed)
        self.assertIn(TSC_ERROR, result.details)

    def test_check_frontend_build_bundler_error_on_stderr_is_reported(self):
        result = self.failed_build(stdout="vite v7 building for production...\n", stderr=VITE_ERROR + "\n")
        self.assertFalse(result.passed)
        self.assertIn("RollupError: Could not resolve './missing'", result.details)


if __name__ == "__main__":
    unittest.main()
