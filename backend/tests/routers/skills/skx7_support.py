# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Shared helpers for the SKX-7 tests (export a skill folder as stored).

Holds a pure-Python git tree hasher, so the round trip can be judged the way
an upstream repository would judge it without shelling out to `git`, and the
readers that turn an export response back into a folder.
"""

import hashlib
import io
import json
import zipfile
from contextlib import contextmanager
from dataclasses import dataclass

from httpx import AsyncClient, Response
from sqlalchemy import event, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models.skills.skill import Skill, SkillVersion
from app.models.workspace import Workspace

from tests.routers.skills.skx9_support import (
    b64,
    canonical_hash,
    sha256_hex,
    stored_text_entry,
)

SKILLS_URL = "/api/workspaces/default/skills"

GIT_EMPTY_TREE_ID = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"

WARNINGS_HEADER = "X-Skill-Export-Warnings"
NAME_DIFFERS_FROM_FOLDER = "name_differs_from_folder"
INCOMPLETE_IMPORT = "incomplete_import"

ZIP_EPOCH = (1980, 1, 1, 0, 0, 0)
UNIX_REGULAR_FILE = 0o100644
UNIX_EXECUTABLE_FILE = 0o100755
ZIP_CREATED_ON_UNIX = 3

POSTGRES_INTEGER_MAX = 2**31 - 1


@dataclass(frozen=True)
class FolderFile:
    data: bytes
    executable: bool = False


Folder = dict[str, FolderFile]


# --- git object ids ---------------------------------------------------------------


def git_object_id(kind: str, body: bytes) -> str:
    return hashlib.sha1(f"{kind} {len(body)}".encode() + b"\0" + body).hexdigest()


def git_blob_id(data: bytes) -> str:
    return git_object_id("blob", data)


def _git_entry_order(name: bytes, is_directory: bool) -> bytes:
    # git compares entry names as bytes with a directory treated as if its
    # name ended in "/", so `run.txt` sorts BEFORE the directory `run`.
    return name + b"/" if is_directory else name


def _nest(folder: Folder) -> dict:
    root: dict = {}
    for path, file in folder.items():
        *directories, name = path.split("/")
        node = root
        for directory in directories:
            node = node.setdefault(directory, {})
            assert isinstance(node, dict), f"{path} descends through a file"
        assert name not in node, f"{path} is both a file and a directory"
        node[name] = file
    return root


def _git_tree_id_of(node: dict) -> str:
    entries = sorted(
        node.items(),
        key=lambda item: _git_entry_order(
            item[0].encode("utf-8"), isinstance(item[1], dict)
        ),
    )
    body = b""
    for name, child in entries:
        if isinstance(child, dict):
            # Tree modes carry no leading zero inside the object: 40000.
            mode, object_id = b"40000", _git_tree_id_of(child)
        else:
            mode = b"100755" if child.executable else b"100644"
            object_id = git_blob_id(child.data)
        body += mode + b" " + name.encode("utf-8") + b"\0" + bytes.fromhex(object_id)
    return git_object_id("tree", body)


def git_tree_id(folder: Folder) -> str:
    """The id `git write-tree` gives a directory holding exactly `folder`."""
    return _git_tree_id_of(_nest(folder))


# --- building a version from a folder ---------------------------------------------


def is_binary(data: bytes) -> bool:
    if b"\0" in data:
        return True
    try:
        data.decode("utf-8")
    except UnicodeDecodeError:
        return True
    return False


def upload_entry(path: str, file: FolderFile) -> dict:
    if is_binary(file.data):
        entry = {"path": path, "content_base64": b64(file.data)}
    else:
        entry = {"path": path, "content": file.data.decode("utf-8")}
    if file.executable:
        entry["executable"] = True
    return entry


def upload_entries(folder: Folder, order: list[str] | None = None) -> list[dict]:
    """`order` scrambles the upload so stored order is not already sorted."""
    paths = order if order is not None else list(folder)
    assert sorted(paths) == sorted(folder), "order must name every path once"
    return [upload_entry(path, folder[path]) for path in paths]


def manifest_bytes(name: str, body: str = "## Steps\n\n1. Lay out the poster.\n") -> bytes:
    return (
        f"---\nname: {name}\ndescription: Lays out posters.\n---\n\n{body}"
    ).encode("utf-8")


async def create_skill(
    client: AsyncClient,
    slug: str,
    folder: Folder,
    order: list[str] | None = None,
    skills_url: str = SKILLS_URL,
    **request,
) -> dict:
    response = await client.post(
        skills_url,
        json={"slug": slug, "files": upload_entries(folder, order)},
        **request,
    )
    assert response.status_code == 201, response.text[:2000]
    return response.json()


async def add_version(
    client: AsyncClient, slug: str, folder: Folder, **request
) -> dict:
    response = await client.post(
        f"{SKILLS_URL}/{slug}/versions",
        json={"files": upload_entries(folder)},
        **request,
    )
    assert response.status_code == 201, response.text[:2000]
    return response.json()


async def publish(client: AsyncClient, slug: str, version: int, **request) -> None:
    response = await client.post(
        f"{SKILLS_URL}/{slug}/versions/{version}/publish", **request
    )
    assert response.status_code == 200, response.text[:2000]


async def seed_version(
    db: AsyncSession,
    slug: str,
    version: int,
    status: str,
    folder: Folder,
    provenance: dict | None = None,
) -> SkillVersion:
    """A text-only version written straight onto the model.

    Two things have no API yet or none that fits: `proposed` / `rejected`
    without a whole approval, and import provenance (SKX-6 writes it; the
    column is immutable after insert, so it must be set on a new row).
    """
    skill = (
        await db.execute(
            select(Skill)
            .join(Workspace, Workspace.id == Skill.workspace_id)
            .where(Workspace.slug == "default", Skill.slug == slug)
        )
    ).scalar_one()
    entries = [
        stored_text_entry(path, file.data.decode("utf-8"), file.executable)
        for path, file in folder.items()
    ]
    row = SkillVersion(
        skill_id=skill.id,
        version=version,
        files=entries,
        status=status,
        content_hash=canonical_hash(entries),
        provenance=provenance,
    )
    db.add(row)
    await db.flush()
    return row


def import_provenance(incomplete: bool) -> dict:
    """`provenance.source` as SKX-6 records it for a GitHub import."""
    excluded = (
        [
            {
                "path": "assets/poster-master.psd",
                "size": 734003,
                "reason": "over_file_limit",
                "role": "content",
            }
        ]
        if incomplete
        else []
    )
    return {
        "user_id": None,
        "user_name": "Dev User",
        "agent_id": None,
        "agent_name": None,
        "credential_id": None,
        "authentication_method": None,
        "source": {
            "source_type": "github",
            "source": "synthetic-org/synthetic-skills",
            "source_url": "https://github.com/synthetic-org/synthetic-skills",
            "ref": None,
            "commit": "1" * 40,
            "skill_path": "skills/poster-kit/SKILL.md",
            "skill_name": "poster-kit",
            "tree_sha": "2" * 40,
            "incomplete": incomplete,
            "excluded": excluded,
        },
    }


# --- reading an export ------------------------------------------------------------


def export_url(slug: str, version: int = 1, skills_url: str = SKILLS_URL) -> str:
    return f"{skills_url}/{slug}/versions/{version}/export"


async def export(
    client: AsyncClient, slug: str, version: int = 1, **request
) -> Response:
    response = await client.get(export_url(slug, version), **request)
    assert response.status_code == 200, (
        f"export of {slug} v{version}: {response.status_code} {response.text[:500]}"
    )
    return response


def open_zip(response: Response) -> zipfile.ZipFile:
    return zipfile.ZipFile(io.BytesIO(response.content))


def unix_mode(entry: zipfile.ZipInfo) -> int:
    return entry.external_attr >> 16


def exported_folder(response: Response, slug: str) -> Folder:
    """The folder a Unix `unzip` would leave under `<slug>/`."""
    root = f"{slug}/"
    folder: Folder = {}
    with open_zip(response) as archive:
        for entry in archive.infolist():
            assert entry.filename.startswith(root), (
                f"{entry.filename} is outside {root}"
            )
            path = entry.filename[len(root):]
            assert path not in folder, f"{path} appears twice"
            folder[path] = FolderFile(
                data=archive.read(entry),
                executable=bool(unix_mode(entry) & 0o111),
            )
    return folder


def export_warnings(response: Response) -> list[str]:
    assert WARNINGS_HEADER in response.headers, (
        f"no {WARNINGS_HEADER} header: {dict(response.headers)}"
    )
    warnings = json.loads(response.headers[WARNINGS_HEADER])
    assert isinstance(warnings, list), warnings
    return warnings


# --- blob payload reads -----------------------------------------------------------


@dataclass(frozen=True)
class BlobPayloadRead:
    statement: str
    bound_values: tuple

    def names(self, data: bytes) -> bool:
        return sha256_hex(data) in self.bound_values


def _flatten(parameters) -> tuple:
    if isinstance(parameters, dict):
        parameters = list(parameters.values())
    flat: list = []
    for value in parameters or ():
        if isinstance(value, (list, tuple, dict)):
            flat.extend(_flatten(value))
        else:
            flat.append(value)
    return tuple(flat)


@contextmanager
def blob_payload_reads(engine: AsyncEngine):
    """Every SELECT fetching `skill_blobs.payload` in the block, with the
    values bound to it, so a test can tell WHICH digests a read asked for."""
    reads: list[BlobPayloadRead] = []

    def record(_conn, _cursor, statement, parameters, _context, _executemany):
        normalized = statement.lower()
        if (
            normalized.lstrip().startswith("select")
            and "skill_blobs" in normalized
            and "payload" in normalized
        ):
            reads.append(BlobPayloadRead(statement, _flatten(parameters)))

    event.listen(engine.sync_engine, "before_cursor_execute", record)
    try:
        yield reads
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", record)
