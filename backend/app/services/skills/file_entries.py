# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The file entries a skill version stores, and how a sent file becomes one.

A text file is stored whole, `{"path", "content"}`. A binary file is stored
as `{"path", "sha256", "size", "binary": true}` and its bytes live in
`skill_blobs` under that digest. Either carries `"executable": true` only
when set, so a bundle without the flag hashes as it did before the flag
existed.

Pure functions only (no DB): the caller looks up the blobs a bundle
references and passes their sizes in.
"""

import base64
import binascii
import hashlib
from collections.abc import Iterator, Mapping
from dataclasses import dataclass

from app.exceptions import ValidationError
from app.schemas.skills.skill import SkillFile


def is_binary(entry: dict) -> bool:
    return entry.get("binary", False)


def is_executable(entry: dict) -> bool:
    return entry.get("executable", False)


def text_content(entry: dict) -> str | None:
    """None for a binary file."""
    return None if is_binary(entry) else entry["content"]


def text_contents(entries: list[dict]) -> Iterator[str]:
    return (entry["content"] for entry in entries if not is_binary(entry))


def blob_digest(entry: dict) -> str | None:
    """The `skill_blobs` digest holding this file's bytes; None for text."""
    return entry["sha256"] if is_binary(entry) else None


def blob_digests(entries: list[dict]) -> set[str]:
    return {entry["sha256"] for entry in entries if is_binary(entry)}


def entry_size(entry: dict) -> int:
    if is_binary(entry):
        return entry["size"]
    return len(entry["content"].encode("utf-8"))


def entry_sha256(entry: dict) -> str:
    if is_binary(entry):
        return entry["sha256"]
    return hashlib.sha256(entry["content"].encode("utf-8")).hexdigest()


def is_text(data: bytes) -> bool:
    # NUL is valid UTF-8, yet a Postgres json column cannot hold it: a file
    # with one can only be kept as bytes.
    if b"\x00" in data:
        return False
    try:
        data.decode("utf-8")
    except UnicodeDecodeError:
        return False
    return True


@dataclass(frozen=True)
class NormalisedFile:
    entry: dict
    # The bytes to keep in `skill_blobs`: set only for a binary file whose
    # bytes arrived with this request.
    new_blob_payload: bytes | None = None


def _sent_bytes(file: SkillFile) -> bytes:
    if file.content is not None:
        return file.content.encode("utf-8")
    try:
        return base64.b64decode(file.content_base64, validate=True)
    except binascii.Error:
        raise ValidationError(
            f"File {file.path} has content_base64 that is not valid base64"
        ) from None


def normalise_file(
    file: SkillFile, held_blob_sizes: Mapping[str, int]
) -> NormalisedFile:
    """The stored entry of a sent file, whichever form it was sent in.

    The bytes decide between text and binary, never the field that carried
    them. `held_blob_sizes` maps the digests this workspace already holds to
    their sizes: a reference to any other digest is refused.
    """
    flags = {"executable": True} if file.executable else {}
    if file.sha256 is not None:
        if file.sha256 not in held_blob_sizes:
            raise ValidationError(
                f"File {file.path} references a binary file this workspace "
                "does not hold; send its bytes as content_base64"
            )
        return NormalisedFile(
            {
                "path": file.path,
                "sha256": file.sha256,
                "size": held_blob_sizes[file.sha256],
                "binary": True,
            }
            | flags
        )
    data = _sent_bytes(file)
    if is_text(data):
        return NormalisedFile({"path": file.path, "content": data.decode("utf-8")} | flags)
    return NormalisedFile(
        {
            "path": file.path,
            "sha256": hashlib.sha256(data).hexdigest(),
            "size": len(data),
            "binary": True,
        }
        | flags,
        new_blob_payload=data,
    )
