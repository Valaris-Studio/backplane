# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-6 — the two receipt extractors.

RED phase. Pure functions in `app.services.skills.import_service`, both over
stored-shape file entries (`{"path", "content"}` for text; a binary entry has
no `content` and is skipped) and both returning `(items, total)`: at most 50
items, and how many there were before the cap.

    extract_outbound_urls(files)   unique http(s) URLs in every text file, sorted
    extract_shell_commands(files)  lines of fenced blocks labelled bash, sh,
                                   shell, zsh or console in Markdown files, in
                                   order, `$ ` stripped, blank and comment
                                   lines skipped

They are a reading aid for whoever decides to publish, not a scan.
"""

import importlib

import pytest

RECEIPT_LIST_CAP = 50


def _extract(name: str, files: list[dict]) -> tuple[list[str], int]:
    module = importlib.import_module("app.services.skills.import_service")
    items, total = getattr(module, name)(files)
    return list(items), total


def _urls(files: list[dict]) -> tuple[list[str], int]:
    return _extract("extract_outbound_urls", files)


def _commands(files: list[dict]) -> tuple[list[str], int]:
    return _extract("extract_shell_commands", files)


def _text(path: str, content: str) -> dict:
    return {"path": path, "content": content}


def _binary(path: str) -> dict:
    return {"path": path, "sha256": "0" * 64, "size": 42, "binary": True}


def _fenced(label: str, *lines: str) -> str:
    return f"```{label}\n" + "\n".join(lines) + "\n```\n"


# --- outbound URLs ------------------------------------------------------------


def test_extract_outbound_urls_returns_unique_urls_sorted_across_text_files():
    files = [
        _text("SKILL.md", "Read https://zeta.example.com/guide then http://alpha.example.org/x\n"),
        _text("scripts/fetch.sh", "#!/bin/sh\ncurl -s https://mid.example.net/schema.json\n"),
        _text("references/more.md", "Again https://zeta.example.com/guide here.\n"),
    ]

    assert _urls(files) == (
        [
            "http://alpha.example.org/x",
            "https://mid.example.net/schema.json",
            "https://zeta.example.com/guide",
        ],
        3,
    )


def test_extract_outbound_urls_without_any_url_is_empty_with_zero_total():
    assert _urls([_text("SKILL.md", "No links here, only words.\n")]) == ([], 0)
    assert _urls([]) == ([], 0)


def test_extract_outbound_urls_ignores_other_schemes_and_bare_hosts():
    content = (
        "ftp://files.example.com/a mailto:team@example.com ssh://git@example.com/r "
        "file:///etc/hosts www.example.com example.com/path\n"
    )

    assert _urls([_text("SKILL.md", content)]) == ([], 0)


def test_extract_outbound_urls_skips_binary_entries():
    files = [_binary("assets/font.ttf"), _text("SKILL.md", "See https://docs.example.com/a\n")]

    assert _urls(files) == (["https://docs.example.com/a"], 1)


@pytest.mark.parametrize(
    "content",
    [
        "[the docs](https://docs.example.com/guide) explain it\n",
        "See <https://docs.example.com/guide> for more\n",
        "It is all at https://docs.example.com/guide.\n",
        "Sources: https://docs.example.com/guide, and others\n",
        'url = "https://docs.example.com/guide"\n',
        "| docs | https://docs.example.com/guide |\n",
        "Fetch `https://docs.example.com/guide` first\n",
    ],
    ids=["markdown-link", "autolink", "sentence-end", "comma", "quoted", "table-cell", "code-span"],
)
def test_extract_outbound_urls_stops_at_the_punctuation_around_a_url(content: str):
    assert _urls([_text("SKILL.md", content)]) == (["https://docs.example.com/guide"], 1)


def test_extract_outbound_urls_keeps_query_and_port():
    content = "Call https://api.example.com:8443/v1/items?page=2&size=50 once\n"

    assert _urls([_text("SKILL.md", content)]) == (
        ["https://api.example.com:8443/v1/items?page=2&size=50"],
        1,
    )


def test_extract_outbound_urls_caps_the_list_at_50_and_reports_the_total():
    urls = [f"https://host-{index:03d}.example.com/page" for index in range(73)]
    files = [
        _text("SKILL.md", "\n".join(reversed(urls[:40])) + "\n"),
        _text("references/more.md", "\n".join(urls[30:]) + "\n"),
    ]

    listed, total = _urls(files)

    assert listed == urls[:RECEIPT_LIST_CAP]
    assert total == 73


def test_extract_outbound_urls_exactly_50_are_all_listed():
    urls = [f"https://host-{index:03d}.example.com/page" for index in range(RECEIPT_LIST_CAP)]

    assert _urls([_text("SKILL.md", "\n".join(urls) + "\n")]) == (urls, RECEIPT_LIST_CAP)


# --- shell commands -----------------------------------------------------------


@pytest.mark.parametrize("label", ["bash", "sh", "shell", "zsh", "console"])
def test_extract_shell_commands_reads_blocks_with_each_shell_label(label: str):
    files = [_text("SKILL.md", "## Setup\n\n" + _fenced(label, "make install", "make check"))]

    assert _commands(files) == (["make install", "make check"], 2)


@pytest.mark.parametrize("label", ["", "python", "json", "text", "yaml", "bashrc"])
def test_extract_shell_commands_ignores_blocks_with_other_labels(label: str):
    files = [_text("SKILL.md", "## Setup\n\n" + _fenced(label, "make install"))]

    assert _commands(files) == ([], 0)


def test_extract_shell_commands_strips_the_prompt_and_skips_blank_and_comment_lines():
    block = _fenced(
        "bash",
        "# install the helper",
        "$ pip install formfiller",
        "",
        "   ",
        "formfiller --check",
        "$ echo $HOME",
    )

    assert _commands([_text("SKILL.md", block)]) == (
        ["pip install formfiller", "formfiller --check", "echo $HOME"],
        3,
    )


def test_extract_shell_commands_keeps_document_order_and_ignores_prose_between_blocks():
    content = (
        "First:\n\n"
        + _fenced("sh", "step-one")
        + "\nThen run `not-a-command` inline, and:\n\n"
        + _fenced("python", "print('skipped')")
        + "\nFinally:\n\n"
        + _fenced("zsh", "step-two", "step-three")
    )

    assert _commands([_text("SKILL.md", content)]) == (["step-one", "step-two", "step-three"], 3)


def test_extract_shell_commands_reads_markdown_files_only():
    block = _fenced("bash", "make install")
    files = [
        _text("scripts/notes.txt", block),
        _text("scripts/run.sh", "#!/bin/sh\nmake install\n"),
        _text("agents/openai.yaml", "note: |\n  " + block.replace("\n", "\n  ")),
        _binary("assets/guide.md"),
        _text("references/setup.md", _fenced("bash", "make docs")),
    ]

    assert _commands(files) == (["make docs"], 1)


def test_extract_shell_commands_without_any_block_is_empty_with_zero_total():
    assert _commands([_text("SKILL.md", "Run make install when ready.\n")]) == ([], 0)
    assert _commands([]) == ([], 0)


def test_extract_shell_commands_caps_the_list_at_50_and_reports_the_total():
    commands = [f"make target-{index:03d}" for index in range(64)]
    files = [
        _text("SKILL.md", _fenced("bash", *commands[:20])),
        _text("references/more.md", _fenced("console", *commands[20:])),
    ]

    listed, total = _commands(files)

    # SKILL.md comes first both as given and by path.
    assert listed == commands[:RECEIPT_LIST_CAP]
    assert total == 64
