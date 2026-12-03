# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-6 — `parse_import_source(source, path=None, ref=None)`.

RED phase. Pure function in `app.services.skills.import_service`: no I/O. It
returns an object with `owner`, `repo`, `ref` and `path` (the last two None
when neither the source nor the body gives them), and refuses everything else
with a 422 `ValarisError`; another host is `unsupported_source_host`.
"""

import importlib

import pytest

from app.exceptions import ValarisError

OWNER_REPO = "anthropics/skills"
REPO_URL = "https://github.com/anthropics/skills"


def _parse(source: str, path: str | None = None, ref: str | None = None):
    module = importlib.import_module("app.services.skills.import_service")
    return module.parse_import_source(source, path=path, ref=ref)


def _parts(parsed) -> tuple:
    return (parsed.owner.lower(), parsed.repo.lower(), parsed.ref, parsed.path)


def _refusal(source: str, path: str | None = None, ref: str | None = None) -> ValarisError:
    with pytest.raises(ValarisError) as refused:
        _parse(source, path=path, ref=ref)
    assert refused.value.status_code == 422
    return refused.value


# --- accepted -----------------------------------------------------------------


@pytest.mark.parametrize(
    ("source", "path", "ref", "expected"),
    [
        (OWNER_REPO, None, None, ("anthropics", "skills", None, None)),
        (OWNER_REPO, "skills/pdf", None, ("anthropics", "skills", None, "skills/pdf")),
        (OWNER_REPO, "skills/pdf", "v1.2.0", ("anthropics", "skills", "v1.2.0", "skills/pdf")),
        (OWNER_REPO, ".", None, ("anthropics", "skills", None, ".")),
        (f"{OWNER_REPO}@v1.2.0", None, None, ("anthropics", "skills", "v1.2.0", None)),
        (f"{OWNER_REPO}@{'a1' * 20}", "skills/pdf", None, ("anthropics", "skills", "a1" * 20, "skills/pdf")),
        (REPO_URL, None, None, ("anthropics", "skills", None, None)),
        (REPO_URL, "skills/pdf", "main", ("anthropics", "skills", "main", "skills/pdf")),
        (f"{REPO_URL}/tree/main", None, None, ("anthropics", "skills", "main", None)),
        (f"{REPO_URL}/tree/main/skills/pdf", None, None, ("anthropics", "skills", "main", "skills/pdf")),
        (
            f"{REPO_URL}/tree/main/skills/.curated/linear",
            None,
            None,
            ("anthropics", "skills", "main", "skills/.curated/linear"),
        ),
        (
            f"{REPO_URL}/blob/main/skills/pdf/SKILL.md",
            None,
            None,
            ("anthropics", "skills", "main", "skills/pdf"),
        ),
        (f"{REPO_URL}/blob/main/SKILL.md", None, None, ("anthropics", "skills", "main", ".")),
        ("my-org/my.repo_name-2", None, None, ("my-org", "my.repo_name-2", None, None)),
    ],
)
def test_parse_import_source_accepts_each_form(source, path, ref, expected):
    assert _parts(_parse(source, path=path, ref=ref)) == expected


@pytest.mark.parametrize(
    ("source", "path", "ref"),
    [
        (f"{OWNER_REPO}@v1", None, "v1"),
        (f"{REPO_URL}/tree/main/skills/pdf", "skills/pdf", "main"),
        (f"{REPO_URL}/blob/main/skills/pdf/SKILL.md", "skills/pdf", None),
    ],
)
def test_parse_import_source_same_ref_or_path_given_twice_is_not_a_conflict(source, path, ref):
    parsed = _parse(source, path=path, ref=ref)

    assert parsed.ref == (ref or "main")
    assert parsed.path == path


def test_parse_import_source_keeps_the_case_of_ref_and_path():
    parsed = _parse(f"{REPO_URL}/tree/Release-2/Plugins/Zotero")

    assert (parsed.ref, parsed.path) == ("Release-2", "Plugins/Zotero")


# --- refused ------------------------------------------------------------------


@pytest.mark.parametrize(
    "source",
    [
        "https://gitlab.com/anthropics/skills",
        "https://bitbucket.org/anthropics/skills",
        "https://github.com.evil.example/anthropics/skills",
        "https://github.com@evil.example/anthropics/skills",
        "https://gist.github.com/anthropics/0123456789abcdef",
        "https://raw.githubusercontent.com/anthropics/skills/main/skills/pdf/SKILL.md",
        "https://api.github.com/repos/anthropics/skills",
        "https://example.com/anthropics/skills/tree/main/skills/pdf",
    ],
)
def test_parse_import_source_other_host_is_unsupported_source_host(source):
    assert _refusal(source).error_code == "unsupported_source_host"


@pytest.mark.parametrize(
    "source",
    [
        "",
        "   ",
        "anthropics",
        "anthropics/",
        "/skills",
        "-anthropics/skills",
        "anthropics/sk ills",
        "anthro pics/skills",
        "anthropics/.",
        "anthropics/..",
        "anthropics/skills/skills/pdf",
        "anthropics/skills?recursive=1",
        "anthropics/skills#main",
        "anthropics/skills%2f..",
        "anthropics/skills@",
        "git@github.com:anthropics/skills.git",
        "https://github.com/anthropics",
        "https://github.com/anthropics/skills/pull/7",
        "https://github.com/anthropics/skills/blob/main/skills/pdf/README.md",
        "https://github.com/-anthropics/skills",
    ],
)
def test_parse_import_source_malformed_source_is_refused(source):
    _refusal(source)


@pytest.mark.parametrize(
    ("source", "path", "ref"),
    [
        (f"{OWNER_REPO}@v1", None, "v2"),
        (f"{REPO_URL}/tree/v1/skills/pdf", None, "main"),
        (f"{REPO_URL}/tree/main/skills/pdf", "skills/docx", None),
        (f"{REPO_URL}/blob/main/skills/pdf/SKILL.md", "skills/docx", None),
        (f"{REPO_URL}/blob/v1/skills/pdf/SKILL.md", None, "main"),
    ],
)
def test_parse_import_source_conflicting_ref_or_path_is_refused(source, path, ref):
    _refusal(source, path=path, ref=ref)


@pytest.mark.parametrize(
    "path",
    [
        "..",
        "../skills",
        "skills/../../etc",
        "skills/pdf/..",
        "/skills/pdf",
        "skills/pdf\x00",
    ],
)
def test_parse_import_source_path_traversal_is_refused(path):
    _refusal(OWNER_REPO, path=path)


def test_parse_import_source_traversal_inside_a_tree_url_is_refused():
    _refusal(f"{REPO_URL}/tree/main/skills/../../../orgs/octocat")


@pytest.mark.parametrize("ref", ["../../../orgs/octocat", "main?recursive=1", "ma in", "main\n"])
def test_parse_import_source_ref_that_would_reshape_the_url_is_refused(ref):
    _refusal(OWNER_REPO, ref=ref)


# --- empty strings are "not given" --------------------------------------------


def test_parse_import_source_empty_path_and_ref_behave_as_not_given():
    assert _parts(_parse(OWNER_REPO, path="", ref="")) == ("anthropics", "skills", None, None)


def test_parse_import_source_empty_body_values_do_not_conflict_with_the_url():
    parsed = _parse(f"{REPO_URL}/tree/v1/skills/pdf", path="", ref="")

    assert _parts(parsed) == ("anthropics", "skills", "v1", "skills/pdf")
