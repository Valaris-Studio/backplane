# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Loads scripts/smoke.py as a fresh module on the standard library alone."""

import importlib.util
import sys
from pathlib import Path

SMOKE_PATH = Path(__file__).resolve().parents[2] / "scripts" / "smoke.py"


def load_smoke(module_name: str = "smoke_under_test"):
    spec = importlib.util.spec_from_file_location(module_name, SMOKE_PATH)
    module = importlib.util.module_from_spec(spec)
    # dataclasses resolve annotations through sys.modules while the module body runs.
    sys.modules[module_name] = module
    spec.loader.exec_module(module)
    return module
