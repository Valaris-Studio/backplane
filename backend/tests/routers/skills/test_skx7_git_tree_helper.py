# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-7: the git tree hasher the round-trip tests judge an export with.

These pin the TEST helper, not the product, and pass on their own. If one
fails, every tree id compared in the other SKX-7 files is meaningless.

The pinned ids were checked once against the real `git` (`git add -A` then
`git write-tree` in a scratch directory outside any repository). Nothing here
shells out.
"""

import hashlib

from tests.routers.skills.skx7_support import (
    GIT_EMPTY_TREE_ID,
    FolderFile,
    git_blob_id,
    git_tree_id,
    is_binary,
)

EMPTY_BLOB_ID = "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391"
HELLO_BLOB_ID = "ce013625030ba8dba906f756967f9e9ca394464a"
HELLO_TREE_ID = "aaa96ced2d9a1c8e72c56b253a0e2fe78393feb7"

README = b"# vector\n"
SHEBANG = b"#!/bin/sh\n"
README_BLOB_ID = "f445ec9a8dd0b999aa6ed8aaf2caeb4f48359186"
SHEBANG_BLOB_ID = "1a2485251c33a70432394c93fb89330ef214bfc9"
RUN_SUBTREE_ID = "061aba707d80ffbce0ade9a37716ef622e73abb0"
VECTOR_TREE_ID = "aa2f156a31cf0a73204a48cc3e5a645358b51740"

VECTOR_FOLDER = {
    "run/go.sh": FolderFile(SHEBANG, executable=True),
    "run.txt": FolderFile(b""),
    "README.md": FolderFile(README),
    "run-all.sh": FolderFile(SHEBANG, executable=True),
}


def sha1_hex(data: bytes) -> str:
    return hashlib.sha1(data).hexdigest()


def test_git_tree_id_empty_folder_is_the_well_known_empty_tree():
    assert git_tree_id({}) == GIT_EMPTY_TREE_ID


def test_git_blob_id_matches_well_known_blobs():
    assert git_blob_id(b"") == EMPTY_BLOB_ID
    assert git_blob_id(b"hello\n") == HELLO_BLOB_ID
    assert git_blob_id(README) == README_BLOB_ID
    assert git_blob_id(SHEBANG) == SHEBANG_BLOB_ID


def test_git_tree_id_single_file_matches_hand_built_object():
    # One entry is 37 bytes: "100644 hello.txt" (16) + NUL (1) + raw blob id (20).
    by_hand = b"tree 37\0" + b"100644 hello.txt\0" + bytes.fromhex(HELLO_BLOB_ID)
    assert sha1_hex(by_hand) == HELLO_TREE_ID

    assert git_tree_id({"hello.txt": FolderFile(b"hello\n")}) == HELLO_TREE_ID


def test_git_tree_id_hand_computed_vector_with_modes_and_directory_ordering():
    # The folder:
    #
    #   README.md    100644  "# vector\n"
    #   run-all.sh   100755  "#!/bin/sh\n"
    #   run.txt      100644  (empty)
    #   run/go.sh    100755  "#!/bin/sh\n"
    #
    # The subtree `run` holds one 33-byte entry:
    #   "100755 go.sh" (12) + NUL (1) + raw blob id (20).
    #
    # The root holds four entries, 140 bytes:
    #   "100644 README.md"  16 + 1 + 20 = 37
    #   "100755 run-all.sh" 17 + 1 + 20 = 38
    #   "100644 run.txt"    14 + 1 + 20 = 35
    #   "40000 run"          9 + 1 + 20 = 30
    #
    # Their order is the point of the vector. git sorts names as bytes with a
    # directory compared as if it ended in "/": "run-all.sh" ("-" is 0x2d),
    # then "run.txt" ("." is 0x2e), then "run/" ("/" is 0x2f). A plain sort by
    # name would put `run` first and give a different id.
    run_subtree = b"tree 33\0" + b"100755 go.sh\0" + bytes.fromhex(SHEBANG_BLOB_ID)
    assert sha1_hex(run_subtree) == RUN_SUBTREE_ID
    root = (
        b"tree 140\0"
        + b"100644 README.md\0" + bytes.fromhex(README_BLOB_ID)
        + b"100755 run-all.sh\0" + bytes.fromhex(SHEBANG_BLOB_ID)
        + b"100644 run.txt\0" + bytes.fromhex(EMPTY_BLOB_ID)
        + b"40000 run\0" + bytes.fromhex(RUN_SUBTREE_ID)
    )
    assert sha1_hex(root) == VECTOR_TREE_ID

    assert git_tree_id(VECTOR_FOLDER) == VECTOR_TREE_ID


def test_git_tree_id_ignores_the_order_files_are_listed_in():
    reversed_folder = dict(reversed(list(VECTOR_FOLDER.items())))

    assert git_tree_id(reversed_folder) == VECTOR_TREE_ID


def test_git_tree_id_changes_with_the_executable_bit():
    without_bit = {**VECTOR_FOLDER, "run-all.sh": FolderFile(SHEBANG)}

    assert git_tree_id(without_bit) != VECTOR_TREE_ID


def test_git_tree_id_changes_with_a_line_ending():
    with_crlf = {**VECTOR_FOLDER, "README.md": FolderFile(b"# vector\r\n")}

    assert git_tree_id(with_crlf) != VECTOR_TREE_ID


def test_is_binary_follows_the_stored_rule():
    assert is_binary(b"\x00\x01font") is True
    assert is_binary(b"valid utf-8 around a NUL\x00\n") is True
    assert is_binary(b"\xff\xfe not utf-8") is True
    assert is_binary(b"") is False
    assert is_binary("﻿café\r\n".encode("utf-8")) is False
