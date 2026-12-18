# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import os
from pathlib import Path
import subprocess
import tomllib

from packaging.version import Version
import pytest
import yaml

REPO_ROOT = Path(__file__).resolve().parents[3]
DESKTOP = REPO_ROOT / "companion/desktop"
TAURI = DESKTOP / "src-tauri"
AUDIT = "bash scripts/verify-all.sh companion-audit"


def test_desktop_audit_is_a_required_ci_step():
    ci = yaml.safe_load((REPO_ROOT / ".github/workflows/ci.yml").read_text())
    steps = [
        step for job in ci["jobs"].values() for step in job["steps"]
        if step.get("run") == AUDIT
    ]
    assert len(steps) == 1
    assert "if" not in steps[0] and not steps[0].get("continue-on-error")

    cloudbuild = REPO_ROOT / "cloudbuild.yaml"  # export-gated
    if cloudbuild.is_file():
        steps = yaml.safe_load(cloudbuild.read_text())["steps"]
        frontend = next(step for step in steps if step["id"] == "lint-frontend")
        assert AUDIT in frontend["args"][-1].splitlines()


@pytest.mark.parametrize("status", [0, 1])
def test_desktop_audit_checks_dev_dependencies_and_propagates_failure(tmp_path, status):
    pnpm = tmp_path / "pnpm"
    pnpm.write_text(f'#!/bin/sh\npwd\necho "$@"\nexit {status}\n')
    pnpm.chmod(0o755)
    result = subprocess.run(
        AUDIT.split(), cwd=REPO_ROOT, env={**os.environ, "PATH": f"{tmp_path}:{os.environ['PATH']}"},
        text=True, capture_output=True, timeout=10,
    )
    assert f"{DESKTOP}\naudit --audit-level high\n" in result.stdout
    assert result.returncode == status


def test_desktop_lock_excludes_zip_versions_affected_by_ghsa_m665_v7pm_7grj():
    lock = tomllib.loads((TAURI / "Cargo.lock").read_text())
    for package in lock["package"]:
        if package["name"] == "zip":
            assert Version(package["version"]) >= Version("9.0.5")


def test_macos_updater_keeps_tls_and_system_proxy_without_optional_zip():
    manifest = tomllib.loads((TAURI / "Cargo.toml").read_text())
    updater = manifest["target"]['cfg(target_os = "macos")']["dependencies"]["tauri-plugin-updater"]
    assert isinstance(updater, dict) and updater["default-features"] is False
    assert {"rustls-tls", "system-proxy"} <= set(updater["features"])
    assert "zip" not in updater["features"]
