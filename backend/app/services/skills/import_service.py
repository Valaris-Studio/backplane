# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Import a skill from a public GitHub repository into a draft.

One skill directory is read at one commit: the ref is resolved first and every
later read names that commit. Nothing is cloned and nothing is run. What is
read goes through the same write path as any other bundle and always lands as
an unpublished draft, so publishing stays a second, explicit step.

The parts, each readable on its own: the pure import rules (source forms,
discovery, slug, exclusions, receipt extraction), the GitHub reader (URLs,
response shapes, git modes), the GitHub phase that decides what the bundle is
without touching the database, and the service on either side of it.
"""

import asyncio
import base64
import hashlib
import math
import posixpath
import re
import time
import uuid
from collections import Counter, deque
from collections.abc import AsyncIterator, Iterable, Iterator
from contextlib import asynccontextmanager, contextmanager
from dataclasses import dataclass, replace
from datetime import datetime, timezone
from difflib import SequenceMatcher
from typing import Literal
from urllib.parse import quote, unquote, urlsplit

import httpx
import yaml
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.exceptions import (
    BadGatewayError,
    ConflictError,
    ForbiddenError,
    PayloadTooLargeError,
    ResourceNotFoundError,
    ValarisError,
    ValidationError,
)
from app.models.skills.skill import Skill, SkillVersion
from app.models.user import User
from app.schemas.skills.skill import SkillFile
from app.schemas.skills.skill_import import (
    SkillImportCandidate,
    SkillImportCandidates,
    SkillImportReceipt,
    SkillImportRequest,
    SkillUpstreamCheckActor,
    SkillUpstreamCheckImported,
    SkillUpstreamCheckRead,
    SkillUpstreamCheckUpstream,
    UpstreamGoneReason,
)
from app.services.skills.file_entries import entry_size, is_binary
from app.services.skills.manifest import SkillManifest, parse_manifest
from app.services.skills.skill_service import (
    MANIFEST_PATH,
    MAX_BUNDLE_BYTES,
    MAX_FILE_BYTES,
    MAX_FILES,
    SkillService,
    ensure_import_may_land_on,
    import_slug_taken,
    import_source_of,
    newest_imported_version,
    stored_manifest,
    validate_file_path,
)
from app.utils import SLUG_FORMAT, slugify

REPOSITORY_ROOT = "."
NEVER_SKILL_DIRECTORIES = frozenset({".git", "node_modules"})
# Width of `skills.origin`.
MAX_ORIGIN_CHARS = 255
IMPORT_DRAFT_DISCARDED_ERROR_CODE = "import_draft_discarded"
# Width of a stored file path (`SkillFile.path`).
MAX_BUNDLE_PATH_CHARS = 1024
MAX_LISTED_CANDIDATES = 500
# Describing a candidate costs one fetch of its SKILL.md, and a repository can
# hold hundreds of skills: the rest are listed from the tree alone.
MAX_DESCRIBED_CANDIDATES = 30
MAX_NEAREST_CANDIDATES = 20
MAX_CANDIDATE_PATH_CHARS = 512
# Ranking compares the asked path with every skill path, each comparison
# quadratic in their lengths: past this many skills they are not ranked.
MAX_RANKED_SKILLS = 200
MAX_RECEIPT_ITEMS = 50
MAX_LISTED_IN_AN_ERROR = 50
# Room to cut a directory down to a bundle with `exclude`, and a bound on what
# exclusion matching has to walk.
MAX_DIRECTORY_FILES = 4 * MAX_FILES

OPENAI_SIDECAR_PATH = "agents/openai.yaml"
OPENAI_SIDECAR_ICON_KEYS = ("icon_small", "icon_large")

# GitHub's own grammar: an owner is letters, digits and hyphens and does not
# start with a hyphen; a repository adds dots and underscores.
_OWNER_FORMAT = re.compile(r"[A-Za-z0-9][A-Za-z0-9-]{0,38}")
_REPOSITORY_FORMAT = re.compile(r"[A-Za-z0-9._-]{1,100}")
# Slash-separated names without anything a URL would read as structure.
_REF_FORMAT = re.compile(r"[A-Za-z0-9._-]+(?:/[A-Za-z0-9._-]+)*")
# Seven is the shortest id git itself prints.
_ABBREVIATED_COMMIT_ID = re.compile(r"[0-9a-fA-F]{7,39}")
_LICENSE_FILE_NAME = re.compile(r"(?:LICEN[SC]E|COPYING)(?:[.-].*)?", re.IGNORECASE)
# Stops at whitespace and at what wraps a URL in prose and Markdown.
_URL = re.compile(r"https?://[^\s<>\"'`()\[\]|]+")
_SENTENCE_PUNCTUATION = ".,;:!?"
_CODE_FENCE = "```"
SHELL_FENCE_LABELS = frozenset({"bash", "sh", "shell", "zsh", "console"})
_SHELL_PROMPT = "$ "
_WINDOWS_DEVICE_NAMES = frozenset(
    {"con", "prn", "aux", "nul"}
    | {f"{port}{number}" for port in ("com", "lpt") for number in range(1, 10)}
)


def _listed(key: str, items: list) -> dict:
    """An error context names at most 50 of anything, beside how many there
    are."""
    return {key: items[:MAX_LISTED_IN_AN_ERROR], f"{key}_total": len(items)}


def _named(items: list[str]) -> str:
    named = ", ".join(items[:MAX_LISTED_IN_AN_ERROR])
    unnamed_count = len(items) - MAX_LISTED_IN_AN_ERROR
    return f"{named} and {unnamed_count} more" if unnamed_count > 0 else named


# --- the source ---------------------------------------------------------------


@dataclass(frozen=True)
class ImportSource:
    owner: str
    repo: str
    # None: the default branch.
    ref: str | None
    # None: list the skills instead of importing one. `.` is the repository
    # root.
    path: str | None


def _invalid_source(detail: str) -> ValidationError:
    return ValidationError(detail, error_code="invalid_import_source")


def _split_github_url(source: str) -> tuple[str, str, str | None, str | None]:
    try:
        url = urlsplit(source)
    except ValueError:
        raise _invalid_source("The source is not a readable URL") from None
    # The whole authority is compared, so a port or `user@` in front of
    # another host never passes for github.com.
    if url.scheme != "https" or url.netloc.lower() != "github.com":
        raise ValidationError(
            "Only public repositories on https://github.com can be imported",
            error_code="unsupported_source_host",
        )
    if url.query or url.fragment:
        raise _invalid_source("The source URL must not carry a query or a fragment")
    match [unquote(segment) for segment in url.path.strip("/").split("/")]:
        case [owner, repo]:
            return owner, repo, None, None
        case [owner, repo, "tree", ref, *directories]:
            return owner, repo, ref, "/".join(directories) or None
        case [owner, repo, "blob", ref, *directories, "SKILL.md"]:
            return owner, repo, ref, "/".join(directories) or REPOSITORY_ROOT
    raise _invalid_source(
        "The source URL must be a GitHub repository, a tree URL, or the URL "
        "of a SKILL.md"
    )


def _agreed(field: str, from_source: str | None, from_body: str | None) -> str | None:
    from_body = from_body or None
    if from_source and from_body and from_source != from_body:
        raise _invalid_source(
            f"The source names {field} {from_source} and the {field} field "
            f"names {from_body}; give it once"
        )
    return from_source or from_body


def has_relative_segment(ref: str) -> bool:
    """A `.` or `..` segment, which a URL would resolve to another path."""
    return any(segment in (".", "..") for segment in ref.split("/"))


def is_abbreviated_commit_id(ref: str) -> bool:
    return bool(_ABBREVIATED_COMMIT_ID.fullmatch(ref))


def _validated_ref(ref: str | None) -> str | None:
    if ref is None:
        return None
    if not _REF_FORMAT.fullmatch(ref) or ".." in ref or has_relative_segment(ref):
        raise _invalid_source("The ref is not a branch, tag or commit name")
    # GitHub resolves an abbreviated id like a full one, fork commits
    # included, and only a full id is checked against the default branch.
    if is_abbreviated_commit_id(ref):
        raise _invalid_source(
            f"The ref {ref} reads as an abbreviated commit id; give the full "
            "40-character commit id, or a branch or tag name"
        )
    return ref


def _validated_path(path: str | None) -> str | None:
    if path is None or path == REPOSITORY_ROOT:
        return path
    has_control_character = any(char < " " or char == "\x7f" for char in path)
    if has_control_character or any(
        segment in ("", ".", "..") for segment in path.split("/")
    ):
        raise _invalid_source(
            "The path must be a directory inside the repository, written "
            "without a leading slash and without . or .. segments"
        )
    return path


def parse_import_source(
    source: str, path: str | None = None, ref: str | None = None
) -> ImportSource:
    """`owner/repo`, `owner/repo@ref`, or a github.com repository, tree or
    SKILL.md blob URL. In a tree or blob URL the ref is the one segment after
    `tree/` or `blob/`: a branch with a slash in its name goes in `ref`."""
    if "://" in source:
        owner, repo, source_ref, source_path = _split_github_url(source)
    else:
        owner_and_repo, at, source_ref = source.partition("@")
        if at and not source_ref:
            raise _invalid_source("The source ends in @ without a ref")
        owner, _, repo = owner_and_repo.partition("/")
        source_path = None
    if (
        not _OWNER_FORMAT.fullmatch(owner)
        or not _REPOSITORY_FORMAT.fullmatch(repo)
        or repo in (".", "..")
    ):
        raise _invalid_source(
            "The source must be owner/repo, owner/repo@ref or a github.com URL"
        )
    return ImportSource(
        owner=owner,
        repo=repo,
        ref=_validated_ref(_agreed("ref", source_ref, ref)),
        path=_validated_path(_agreed("path", source_path, path)),
    )


RefKind = Literal["default_branch", "named_ref", "commit"]
_COMMIT_ID = re.compile(r"[0-9a-fA-F]{40}")


def ref_kind(ref: str | None) -> RefKind:
    if ref is None:
        return "default_branch"
    return "commit" if _COMMIT_ID.fullmatch(ref) else "named_ref"


def skill_origin(source: ImportSource) -> str:
    return f"github:{source.owner.lower()}/{source.repo.lower()}/{source.path}"


# --- what a repository tree holds ---------------------------------------------


@dataclass(frozen=True)
class TreeEntry:
    path: str
    kind: Literal["file", "directory", "symlink", "submodule"]
    sha: str
    size: int = 0
    executable: bool = False


@dataclass(frozen=True)
class SkillDirectory:
    path: str
    files: int
    bytes: int


def _containing_directories(path: str) -> Iterator[str]:
    yield REPOSITORY_ROOT
    segments = path.split("/")[:-1]
    for depth in range(1, len(segments) + 1):
        yield "/".join(segments[:depth])


def discover_skill_directories(entries: Iterable[TreeEntry]) -> list[SkillDirectory]:
    """Every directory holding a file named exactly SKILL.md, at any depth,
    sorted by path. A skill counts every file under it, nested skills too."""
    files = [entry for entry in entries if entry.kind == "file"]
    skill_directories = set()
    for file in files:
        *directories, name = file.path.split("/")
        if name == MANIFEST_PATH and NEVER_SKILL_DIRECTORIES.isdisjoint(directories):
            skill_directories.add("/".join(directories) or REPOSITORY_ROOT)
    file_counts: Counter[str] = Counter()
    byte_counts: Counter[str] = Counter()
    for file in files:
        for directory in _containing_directories(file.path):
            if directory in skill_directories:
                file_counts[directory] += 1
                byte_counts[directory] += file.size
    return [
        SkillDirectory(directory, file_counts[directory], byte_counts[directory])
        for directory in sorted(skill_directories)
    ]


def nearest_skill_paths(asked: str, skill_paths: list[str]) -> list[str]:
    """The 20 skill paths most like the asked one; of a repository with more
    than 200 skills, its first 20 in path order."""
    if len(skill_paths) > MAX_RANKED_SKILLS:
        return skill_paths[:MAX_NEAREST_CANDIDATES]
    return sorted(
        skill_paths,
        key=lambda path: SequenceMatcher(None, asked, path).ratio(),
        reverse=True,
    )[:MAX_NEAREST_CANDIDATES]


def path_in_repository(skill_directory: str, bundle_path: str) -> str:
    if skill_directory == REPOSITORY_ROOT:
        return bundle_path
    return f"{skill_directory}/{bundle_path}"


def bundle_tree_entries(
    entries: Iterable[TreeEntry], skill_directory: str
) -> dict[str, TreeEntry]:
    """Everything under the skill directory but the directories themselves,
    keyed by its path inside the bundle."""
    prefix = path_in_repository(skill_directory, "")
    return {
        entry.path[len(prefix) :]: entry
        for entry in entries
        if entry.kind != "directory" and entry.path.startswith(prefix)
    }


# --- what goes into the bundle ------------------------------------------------


def derive_slug(skill_name: str, skill_directory: str) -> str | None:
    """The frontmatter name when it is a slug, else the directory name when
    it is one, else the name slugified. None when nothing is left of it."""
    directory_name = skill_directory.rpartition("/")[2]
    for candidate in (skill_name, directory_name):
        if SLUG_FORMAT.fullmatch(candidate):
            return candidate
    return slugify(skill_name, fallback="") or None


def match_exclusions(
    bundle_paths: Iterable[str], exclude: list[str]
) -> tuple[set[str], list[str]]:
    """(the paths left out, the entries that matched no file). An entry is an
    exact path, or a directory prefix when it ends in `/`."""
    bundle_paths = list(bundle_paths)
    excluded: set[str] = set()
    unmatched = []
    for entry in exclude:
        matched = {
            path
            for path in bundle_paths
            if (path.startswith(entry) if entry.endswith("/") else path == entry)
        }
        if not matched:
            unmatched.append(entry)
        excluded |= matched
    return excluded, unmatched


def is_unwritable_on_windows(path: str) -> bool:
    """A segment that is a device name (with or without an extension), ends
    in a dot or a space, or holds a colon."""
    return any(
        segment.endswith((".", " "))
        or ":" in segment
        or segment.partition(".")[0].lower() in _WINDOWS_DEVICE_NAMES
        for segment in path.split("/")
    )


@dataclass(frozen=True)
class ImportedTree:
    """What tells one import of a skill directory from another, known from
    the repository tree alone."""

    tree_sha: str
    # (bundle path, size, why it is left out)
    left_out: frozenset[tuple[str, int, str]]


@dataclass(frozen=True)
class BundlePlan:
    kept: dict[str, TreeEntry]
    # Bundle path -> (size, why it is left out).
    left_out: dict[str, tuple[int, str]]

    def imported_tree(self, tree_sha: str) -> ImportedTree:
        return ImportedTree(
            tree_sha,
            frozenset(
                (path, size, reason) for path, (size, reason) in self.left_out.items()
            ),
        )


def _over_limit(detail: str, rule: str, limit: int, kept: dict[str, TreeEntry]):
    """The files worth leaving out come first, and the totals cover every kept
    file: a client that is shown only 50 can still tell how far over it is.
    SKILL.md cannot be left out, so it never takes one of the 50 places, but
    it is part of the totals."""
    largest_first = sorted(kept.items(), key=lambda item: (-item[1].size, item[0]))
    may_be_left_out = [
        {"path": path, "size": entry.size}
        for path, entry in largest_first
        if path != MANIFEST_PATH
    ]
    return PayloadTooLargeError(
        f"{detail} Leave files out with exclude and try again.",
        error_code="skill_bundle_over_limit",
        context={
            "rule": rule,
            "limit": limit,
            "files": may_be_left_out[:MAX_LISTED_IN_AN_ERROR],
            "files_total": len(kept),
            "bytes_total": sum(entry.size for entry in kept.values()),
        },
    )


def plan_bundle(entries: dict[str, TreeEntry], exclude: list[str]) -> BundlePlan:
    """Which files of a skill directory to fetch, decided from the tree alone
    so every refusal comes before the first file is read."""
    if len(entries) > MAX_DIRECTORY_FILES:
        raise PayloadTooLargeError(
            f"The skill directory holds {len(entries)} files and an import "
            f"considers at most {MAX_DIRECTORY_FILES}.",
            error_code="skill_bundle_over_limit",
            context={
                "rule": "max_directory_files",
                "limit": MAX_DIRECTORY_FILES,
                "files_total": len(entries),
            },
        )
    not_plain_files = sorted(
        path for path, entry in entries.items() if entry.kind != "file"
    )
    if not_plain_files:
        raise ValidationError(
            "The skill holds symbolic links or submodules, which cannot be "
            f"imported: {_named(not_plain_files)}",
            error_code="unsupported_tree_entries",
            context=_listed("paths", not_plain_files),
        )
    excluded_by_caller, unmatched = match_exclusions(entries, exclude)
    if unmatched:
        raise ValidationError(
            f"exclude names no file of the skill: {_named(unmatched)}",
            error_code="exclude_matches_no_file",
            context=_listed("unmatched", unmatched),
        )
    if MANIFEST_PATH in excluded_by_caller:
        raise ValidationError(f"{MANIFEST_PATH} cannot be excluded")
    left_out = {
        path: (entry.size, "excluded_by_caller")
        for path, entry in entries.items()
        if path in excluded_by_caller
    } | {
        path: (entry.size, "over_file_limit")
        for path, entry in entries.items()
        if path not in excluded_by_caller and entry.size > MAX_FILE_BYTES
    }
    if MANIFEST_PATH in left_out:
        raise PayloadTooLargeError(f"{MANIFEST_PATH} exceeds {MAX_FILE_BYTES} bytes")
    kept = {path: entry for path, entry in entries.items() if path not in left_out}
    over_long_paths = [path for path in kept if len(path) > MAX_BUNDLE_PATH_CHARS]
    if over_long_paths:
        raise ValidationError(
            f"A file path is limited to {MAX_BUNDLE_PATH_CHARS} characters: "
            f"{_named(over_long_paths)}",
            error_code="file_path_too_long",
            context=_listed("paths", over_long_paths),
        )
    unwritable_on_windows = sorted(filter(is_unwritable_on_windows, kept))
    if unwritable_on_windows:
        raise ValidationError(
            "The skill holds files a Windows runner cannot write; leave them "
            f"out with exclude: {_named(unwritable_on_windows)}",
            error_code="unsupported_file_names",
            context=_listed("paths", unwritable_on_windows),
        )
    if len(kept) > MAX_FILES:
        raise _over_limit(
            f"The skill has {len(kept)} files and a skill is limited to "
            f"{MAX_FILES} files.",
            "max_files",
            MAX_FILES,
            kept,
        )
    kept_bytes = sum(entry.size for entry in kept.values())
    if kept_bytes > MAX_BUNDLE_BYTES:
        raise _over_limit(
            f"The skill is {kept_bytes} bytes and a skill is limited to "
            f"{MAX_BUNDLE_BYTES} bytes.",
            "max_bundle_bytes",
            MAX_BUNDLE_BYTES,
            kept,
        )
    return BundlePlan(kept=kept, left_out=left_out)


def icon_paths(openai_sidecar: str | None) -> set[str]:
    """The bundle paths `agents/openai.yaml` names as the skill's icons."""
    try:
        sidecar = yaml.safe_load(openai_sidecar or "")
    except (yaml.YAMLError, ValueError, RecursionError):
        return set()
    interface = sidecar.get("interface") if isinstance(sidecar, dict) else None
    if not isinstance(interface, dict):
        return set()
    return {
        posixpath.normpath(icon)
        for key in OPENAI_SIDECAR_ICON_KEYS
        if isinstance(icon := interface.get(key), str)
    }


def describe_left_out(
    left_out: dict[str, tuple[int, str]], icons: set[str]
) -> list[dict]:
    return [
        {
            "path": path,
            "size": size,
            "reason": reason,
            "role": "icon" if path in icons else "content",
        }
        for path, (size, reason) in sorted(left_out.items())
    ]


def license_file_paths(bundle_paths: Iterable[str]) -> list[str]:
    return sorted(
        path
        for path in bundle_paths
        if _LICENSE_FILE_NAME.fullmatch(path.rpartition("/")[2])
    )


def read_manifest(manifest_bytes: bytes) -> SkillManifest:
    try:
        return parse_manifest(manifest_bytes.decode("utf-8"))
    except UnicodeDecodeError:
        raise ValidationError(f"The root {MANIFEST_PATH} must be UTF-8 text") from None


# --- what the receipt points out ----------------------------------------------


def _capped(items: list[str]) -> tuple[list[str], int]:
    return items[:MAX_RECEIPT_ITEMS], len(items)


def extract_outbound_urls(files: list[dict]) -> tuple[list[str], int]:
    """(the first 50 of the unique http(s) URLs in the text files, sorted;
    how many there are)."""
    urls = {
        url.rstrip(_SENTENCE_PUNCTUATION)
        for entry in files
        if not is_binary(entry)
        for url in _URL.findall(entry["content"])
    }
    return _capped(sorted(urls))


def _shell_fence_lines(markdown: str) -> Iterator[str]:
    inside_fence = False
    inside_shell_fence = False
    for line in markdown.splitlines():
        stripped = line.strip()
        if stripped.startswith(_CODE_FENCE):
            label = stripped.removeprefix(_CODE_FENCE).strip().lower()
            inside_shell_fence = not inside_fence and label in SHELL_FENCE_LABELS
            inside_fence = not inside_fence
        elif inside_shell_fence and stripped and not stripped.startswith("#"):
            yield stripped.removeprefix(_SHELL_PROMPT)


def extract_shell_commands(files: list[dict]) -> tuple[list[str], int]:
    """(the first 50 lines of the shell-labelled fenced blocks in the
    Markdown files, in order; how many there are)."""
    return _capped(
        [
            command
            for entry in files
            if not is_binary(entry) and entry["path"].lower().endswith(".md")
            for command in _shell_fence_lines(entry["content"])
        ]
    )


# --- GitHub -------------------------------------------------------------------

GITHUB_API = "https://api.github.com"
# File bytes come from the raw host, never the blob API: it streams a file as
# it is, so the byte cap holds while reading, and it does not draw on the
# metadata quota (the blob API costs one quota call per file).
GITHUB_RAW = "https://raw.githubusercontent.com"
GITHUB_TIMEOUT = httpx.Timeout(20.0)
_GIT_OBJECT_ID = re.compile(r"[0-9a-f]{40}")
_GIT_MODE_EXECUTABLE = "100755"
_KIND_BY_GIT_MODE = {
    "040000": "directory",
    "120000": "symlink",
    "160000": "submodule",
}
# What git stores in place of a file kept in Git LFS. The raw host serves this
# pointer, not the file.
_LFS_POINTER_OPENING = b"version https://git-lfs.github.com/spec/v1"
# How GitHub's compare describes a head that the base branch already holds.
_HELD_BY_BASE_BRANCH = ("identical", "behind")


class SourceRateLimitedError(ValarisError):
    status_code = 429
    detail = "GitHub is rate limiting this server; try again after the reset time"
    error_code = "source_rate_limited"


class SourceTimeoutError(ValarisError):
    status_code = 504
    detail = "GitHub did not answer in time; try again"
    error_code = "source_timeout"


class SourceBytesMismatchError(BadGatewayError):
    detail = "GitHub served a file that is not the one its tree names"
    error_code = "source_unavailable"


def github_tree_url(source: ImportSource, commit_sha: str, directory: str) -> str:
    """Where a person can look at the directory as it was imported."""
    repository_at_commit = (
        f"https://github.com/{source.owner}/{source.repo}/tree/{commit_sha}"
    )
    if directory == REPOSITORY_ROOT:
        return repository_at_commit
    return f"{repository_at_commit}/{quote(directory, safe='/')}"


def is_lfs_pointer(file_bytes: bytes) -> bool:
    return file_bytes.startswith(_LFS_POINTER_OPENING)


def git_blob_id(file_bytes: bytes) -> str:
    return hashlib.sha1(
        b"blob %d\x00" % len(file_bytes) + file_bytes, usedforsecurity=False
    ).hexdigest()


def _rate_limit_reset(response: httpx.Response) -> int | None:
    reset = response.headers.get("x-ratelimit-reset", "")
    return int(reset) if reset.isdigit() else None


def _is_rate_limited(response: httpx.Response) -> bool:
    # GitHub answers 403 both for a spent quota and for a refused request:
    # only the quota header tells them apart.
    return response.status_code == 429 or (
        response.status_code == 403
        and response.headers.get("x-ratelimit-remaining") == "0"
    )


def _unexpected_answer(response: httpx.Response) -> BadGatewayError:
    return BadGatewayError(
        f"GitHub answered {response.status_code}", error_code="source_unavailable"
    )


def _unreachable() -> BadGatewayError:
    return BadGatewayError(
        "GitHub could not be reached", error_code="source_unavailable"
    )


@contextmanager
def _reading_github_answer() -> Iterator[None]:
    """An answer that is not JSON, or not the JSON expected, is GitHub's
    failure: whatever reading it trips over leaves as a 502."""
    try:
        yield
    except (KeyError, TypeError, ValueError):
        raise BadGatewayError(
            "GitHub answered in a shape this server does not read",
            error_code="source_unavailable",
        ) from None


def _git_object_id(value: object) -> str:
    if not isinstance(value, str) or not _GIT_OBJECT_ID.fullmatch(value):
        raise ValueError(value)
    return value


def _tree_entry(item: dict) -> TreeEntry:
    path, mode, size = item["path"], item["mode"], item.get("size", 0)
    if not (isinstance(path, str) and isinstance(mode, str) and isinstance(size, int)):
        raise TypeError(item)
    return TreeEntry(
        path=path,
        kind=_KIND_BY_GIT_MODE.get(mode, "file"),
        sha=_git_object_id(item["sha"]),
        size=size,
        executable=mode == _GIT_MODE_EXECUTABLE,
    )


@dataclass(frozen=True)
class RepositoryFacts:
    default_branch: str
    license_spdx_id: str | None


@dataclass(frozen=True)
class ResolvedCommit:
    sha: str
    root_tree_sha: str


class GitHubRepositoryReader:
    """Reads one public repository. Every URL is one of the fixed templates
    below, filled with a validated owner, repository and commit and with
    percent-encoded path segments. Redirects are never followed: a renamed
    repository must be asked for by its current name."""

    def __init__(
        self, http_client: httpx.AsyncClient, token: str, owner: str, repo: str
    ):
        self._http = http_client
        self._repository = f"{owner}/{repo}"
        # Metadata calls only: the token never reaches the raw host.
        self._metadata_headers = {"Accept": "application/vnd.github+json"}
        if token:
            self._metadata_headers["Authorization"] = f"Bearer {token}"

    async def read_repository(self) -> RepositoryFacts:
        repository = self._json_object(await self._metadata(""))
        # The server's token may be able to read what the caller cannot: only
        # a repository that says it is public is read any further.
        if repository.get("private") is not False:
            raise self._not_found_or_private()
        with _reading_github_answer():
            default_branch = repository["default_branch"]
            if not isinstance(default_branch, str):
                raise TypeError(default_branch)
        license_ = repository.get("license")
        spdx_id = license_.get("spdx_id") if isinstance(license_, dict) else None
        return RepositoryFacts(
            default_branch, spdx_id if isinstance(spdx_id, str) else None
        )

    async def resolve_commit(self, ref: str | None) -> ResolvedCommit:
        # HEAD is the default branch.
        response = await self._metadata(f"/commits/{quote(ref or 'HEAD', safe='/')}")
        # 422 is GitHub's answer for a ref it cannot find in a repository it has.
        if response.status_code == 422:
            raise ResourceNotFoundError(
                f"{self._repository} has no branch, tag or commit named {ref}",
                error_code="source_ref_not_found",
            )
        commit = self._json_object(response)
        with _reading_github_answer():
            return ResolvedCommit(
                _git_object_id(commit["sha"]),
                _git_object_id(commit["commit"]["tree"]["sha"]),
            )

    async def default_branch_holds(self, default_branch: str, commit_sha: str) -> bool:
        # Base is the branch and head the commit, so `behind` reads: the
        # branch already has this commit.
        response = await self._metadata(
            f"/compare/{quote(default_branch, safe='/')}...{commit_sha}"
        )
        # A commit that shares no history with the branch cannot be compared.
        if response.status_code == 404:
            return False
        comparison = self._json_object(response)
        with _reading_github_answer():
            return comparison["status"] in _HELD_BY_BASE_BRANCH

    async def read_tree(self, commit_sha: str) -> list[TreeEntry]:
        tree = self._json_object(
            await self._metadata(f"/git/trees/{commit_sha}", recursive="1")
        )
        # A truncated tree is missing files without saying which: importing
        # from it would drop them silently.
        if tree.get("truncated"):
            raise ValidationError(
                f"{self._repository} is too large to list in one request",
                error_code="repository_too_large",
            )
        with _reading_github_answer():
            return [_tree_entry(item) for item in tree["tree"]]

    async def read_file(self, commit_sha: str, file: TreeEntry, max_bytes: int) -> bytes:
        """Stops reading one byte past `max_bytes`, whatever size the tree
        announced."""
        url = (
            f"{GITHUB_RAW}/{self._repository}/{commit_sha}/"
            f"{quote(file.path, safe='/')}"
        )
        received = bytearray()
        try:
            async with self._http.stream(
                "GET",
                url,
                # The bytes counted and checked are then the file's own.
                headers={"Accept-Encoding": "identity"},
                follow_redirects=False,
                timeout=GITHUB_TIMEOUT,
            ) as response:
                if response.status_code != 200:
                    raise _unexpected_answer(response)
                async for chunk in response.aiter_bytes():
                    received += chunk
                    if len(received) > max_bytes:
                        raise PayloadTooLargeError(
                            f"File {file.path} exceeds {max_bytes} bytes"
                        )
        except httpx.HTTPError:
            raise _unreachable() from None
        file_bytes = bytes(received)
        # The raw host is a second server, addressed by path: the blob id is
        # what ties the bytes it sends to the tree that was read.
        if git_blob_id(file_bytes) != file.sha:
            raise SourceBytesMismatchError()
        return file_bytes

    async def _metadata(self, path: str, **params: str) -> httpx.Response:
        try:
            response = await self._http.get(
                f"{GITHUB_API}/repos/{self._repository}{path}",
                params=params or None,
                headers=self._metadata_headers,
                follow_redirects=False,
                timeout=GITHUB_TIMEOUT,
            )
        except httpx.HTTPError:
            raise _unreachable() from None
        if _is_rate_limited(response):
            raise SourceRateLimitedError(
                context={"reset_at": _rate_limit_reset(response)}
            )
        return response

    def _not_found_or_private(self) -> ResourceNotFoundError:
        return ResourceNotFoundError(
            f"{self._repository} does not exist or is private",
            error_code="source_not_found_or_private",
        )

    def _json_object(self, response: httpx.Response) -> dict:
        if response.status_code == 404:
            raise self._not_found_or_private()
        if response.status_code != 200:
            raise _unexpected_answer(response)
        with _reading_github_answer():
            answer = response.json()
            if not isinstance(answer, dict):
                raise TypeError(answer)
        return answer


async def get_skill_import_http_client() -> AsyncIterator[httpx.AsyncClient]:
    # `trust_env=False`: no proxy and no netrc credentials from the environment.
    async with httpx.AsyncClient(
        trust_env=False, follow_redirects=False
    ) as http_client:
        yield http_client


# --- the per-caller budget ----------------------------------------------------

# (window in seconds, calls allowed in it), discovery and import alike.
IMPORT_CALL_BUDGETS = ((60, 10), (3600, 60))
_LONGEST_BUDGET_WINDOW_SECONDS = max(window for window, _ in IMPORT_CALL_BUDGETS)
# Per process: behind N replicas a caller gets up to N times the budget.
_import_calls_by_user: dict[uuid.UUID, deque[float]] = {}


class ImportRateLimitedError(ValarisError):
    status_code = 429
    detail = "Too many imports in a short time; try again later"
    error_code = "import_rate_limited"


def reset_import_budget() -> None:
    _import_calls_by_user.clear()


def spend_import_call(user_id: uuid.UUID) -> None:
    now = time.monotonic()
    calls = _import_calls_by_user.setdefault(user_id, deque())
    while calls and calls[0] <= now - _LONGEST_BUDGET_WINDOW_SECONDS:
        calls.popleft()
    for window_seconds, allowed_calls in IMPORT_CALL_BUDGETS:
        calls_in_window = [call for call in calls if call > now - window_seconds]
        if len(calls_in_window) >= allowed_calls:
            window_frees_a_call_at = calls_in_window[-allowed_calls] + window_seconds
            raise ImportRateLimitedError(
                context={
                    "retry_after_seconds": max(
                        1, math.ceil(window_frees_a_call_at - now)
                    )
                }
            )
    calls.append(now)


# --- reading the skill from GitHub --------------------------------------------

GITHUB_PHASE_DEADLINE_SECONDS = 60
MAX_CONCURRENT_RAW_FETCHES = 6
MAX_CONCURRENT_GITHUB_PHASES = 2
# An asyncio semaphore belongs to the event loop it first waited on, so the
# slots are made again whenever the running loop is another one.
_github_phase_slots: tuple[asyncio.AbstractEventLoop, asyncio.Semaphore] | None = None


def _github_phase_slots_of_running_loop() -> asyncio.Semaphore:
    global _github_phase_slots
    running_loop = asyncio.get_running_loop()
    if _github_phase_slots is None or _github_phase_slots[0] is not running_loop:
        _github_phase_slots = (
            running_loop,
            asyncio.Semaphore(MAX_CONCURRENT_GITHUB_PHASES),
        )
    return _github_phase_slots[1]


@dataclass(frozen=True)
class PreparedImport:
    """What is settled before GitHub is read, as plain values: the database
    connection is given back while reading."""

    source: ImportSource
    exclude: list[str]
    requested_slug: str | None
    # Of the skill this workspace already imported from the same origin.
    stored_slug: str | None = None
    already_imported: ImportedTree | None = None


@dataclass(frozen=True)
class UpstreamUnchanged:
    """The workspace's newest import of this skill is what upstream holds."""


@dataclass(frozen=True)
class FetchedSkill:
    commit_sha: str
    ref_kind: RefKind
    tree_sha: str
    repository_spdx_id: str | None
    plan: BundlePlan
    file_bytes: dict[str, bytes]
    manifest: SkillManifest


@asynccontextmanager
async def _github_phase() -> AsyncIterator[None]:
    """One deadline covers everything a request asks of GitHub, the wait for
    one of the two slots included."""
    try:
        async with (
            asyncio.timeout(GITHUB_PHASE_DEADLINE_SECONDS),
            _github_phase_slots_of_running_loop(),
        ):
            yield
    except TimeoutError:
        raise SourceTimeoutError() from None


async def read_skill_upstream(
    http_client: httpx.AsyncClient, prepared: PreparedImport
) -> SkillImportCandidates | UpstreamUnchanged | FetchedSkill:
    """Everything the import asks of GitHub, and no database access: decides
    what the bundle is."""
    async with _github_phase():
        return await _read_skill_upstream(http_client, prepared)


async def _read_skill_upstream(
    http_client: httpx.AsyncClient, prepared: PreparedImport
) -> SkillImportCandidates | UpstreamUnchanged | FetchedSkill:
    source = prepared.source
    repository = GitHubRepositoryReader(
        http_client, settings.SKILLS_IMPORT_GITHUB_TOKEN, source.owner, source.repo
    )
    repository_facts = await repository.read_repository()
    commit = await repository.resolve_commit(source.ref)
    # GitHub serves the commits of every fork through the parent repository's
    # URLs: a bare commit id is this repository's only when its default
    # branch holds it.
    if ref_kind(source.ref) == "commit" and not await repository.default_branch_holds(
        repository_facts.default_branch, commit.sha
    ):
        raise ValidationError(
            f"Commit {commit.sha} is not on the default branch of "
            f"{source.owner}/{source.repo}; name the branch or tag that holds "
            "it instead",
            error_code="commit_not_on_default_branch",
        )
    tree = await repository.read_tree(commit.sha)
    skill_directories = discover_skill_directories(tree)
    if source.path is None:
        return await _list_candidates(repository, commit, tree, skill_directories)

    skill_directory = source.path
    skill_paths = [directory.path for directory in skill_directories]
    if skill_directory not in skill_paths:
        raise ResourceNotFoundError(
            f"{source.owner}/{source.repo} has no {MANIFEST_PATH} at {skill_directory}",
            error_code="skill_not_found_at_path",
            context={
                "candidates": nearest_skill_paths(skill_directory, skill_paths),
                "candidates_total": len(skill_paths),
            },
        )
    origin = skill_origin(source)
    if len(origin) > MAX_ORIGIN_CHARS:
        raise ValidationError(
            f"The skill's path is too long to record: {origin} is over "
            f"{MAX_ORIGIN_CHARS} characters"
        )
    plan = plan_bundle(bundle_tree_entries(tree, skill_directory), prepared.exclude)
    tree_sha = skill_tree_sha(tree, commit, skill_directory)
    if prepared.already_imported == plan.imported_tree(tree_sha):
        return UpstreamUnchanged()
    file_bytes = await _read_files(repository, commit, plan.kept)
    return FetchedSkill(
        commit_sha=commit.sha,
        ref_kind=ref_kind(source.ref),
        tree_sha=tree_sha,
        repository_spdx_id=repository_facts.license_spdx_id,
        plan=plan,
        file_bytes=file_bytes,
        manifest=read_manifest(file_bytes[MANIFEST_PATH]),
    )


def skill_tree_sha(
    tree: list[TreeEntry], commit: ResolvedCommit, skill_directory: str
) -> str:
    if skill_directory == REPOSITORY_ROOT:
        return commit.root_tree_sha
    return next(
        entry.sha
        for entry in tree
        if entry.kind == "directory" and entry.path == skill_directory
    )


@dataclass(frozen=True)
class UpstreamTip:
    """The skill directory at the tip of the ref it was imported from."""

    commit_sha: str
    tree_sha: str


@dataclass(frozen=True)
class SourceGone:
    reason: UpstreamGoneReason
    # Skill paths the repository holds now, the most like the lost one first.
    candidates: tuple[str, ...] = ()


def is_offerable_candidate(path: str) -> bool:
    """A path from a repository anyone controls, stored for every reader: held
    to the importer's file path rules, the repository root aside."""
    if path == REPOSITORY_ROOT:
        return True
    if len(path) > MAX_CANDIDATE_PATH_CHARS:
        return False
    try:
        validate_file_path(path)
    except ValidationError:
        return False
    return True


async def read_upstream_tip(
    http_client: httpx.AsyncClient, source: ImportSource
) -> UpstreamTip | SourceGone:
    """What an import reads of GitHub up to the tree, and no file. Only
    GitHub saying the repository, the ref or the skill is not there reads as
    gone: any other failure is raised as the import raises it."""
    async with _github_phase():
        repository = GitHubRepositoryReader(
            http_client, settings.SKILLS_IMPORT_GITHUB_TOKEN, source.owner, source.repo
        )
        try:
            await repository.read_repository()
            commit = await repository.resolve_commit(source.ref)
            tree = await repository.read_tree(commit.sha)
        except ResourceNotFoundError as not_found:
            return SourceGone(not_found.error_code)
    skill_paths = [directory.path for directory in discover_skill_directories(tree)]
    if source.path not in skill_paths:
        offerable_paths = [path for path in skill_paths if is_offerable_candidate(path)]
        return SourceGone(
            "skill_not_found_at_path",
            tuple(nearest_skill_paths(source.path, offerable_paths)),
        )
    return UpstreamTip(commit.sha, skill_tree_sha(tree, commit, source.path))


async def _read_files(
    repository: GitHubRepositoryReader,
    commit: ResolvedCommit,
    kept: dict[str, TreeEntry],
) -> dict[str, bytes]:
    fetch_slots = asyncio.Semaphore(MAX_CONCURRENT_RAW_FETCHES)

    async def read(file: TreeEntry) -> bytes:
        async with fetch_slots:
            return await repository.read_file(commit.sha, file, MAX_FILE_BYTES)

    try:
        # A task group cancels the fetches still running when one fails.
        async with asyncio.TaskGroup() as fetches:
            reads = {
                path: fetches.create_task(read(file)) for path, file in kept.items()
            }
    except ExceptionGroup as failures:
        raise failures.exceptions[0] from None
    file_bytes = {path: fetched.result() for path, fetched in reads.items()}
    lfs_pointers = sorted(
        path for path, data in file_bytes.items() if is_lfs_pointer(data)
    )
    if lfs_pointers:
        raise ValidationError(
            "The skill holds Git LFS files, which cannot be imported: "
            f"{_named(lfs_pointers)}",
            error_code="unsupported_tree_entries",
            context=_listed("paths", lfs_pointers),
        )
    return file_bytes


async def _list_candidates(
    repository: GitHubRepositoryReader,
    commit: ResolvedCommit,
    tree: list[TreeEntry],
    skill_directories: list[SkillDirectory],
) -> SkillImportCandidates:
    file_by_path = {entry.path: entry for entry in tree if entry.kind == "file"}
    candidates = []
    for index, directory in enumerate(skill_directories[:MAX_LISTED_CANDIDATES]):
        name = description = warning = None
        if index < MAX_DESCRIBED_CANDIDATES:
            try:
                manifest = read_manifest(
                    await repository.read_file(
                        commit.sha,
                        file_by_path[path_in_repository(directory.path, MANIFEST_PATH)],
                        MAX_FILE_BYTES,
                    )
                )
                name, description = manifest.name, manifest.description
            # One unreadable SKILL.md must not hide the other skills.
            except (
                ValidationError,
                PayloadTooLargeError,
                SourceBytesMismatchError,
            ) as refusal:
                warning = str(refusal.detail)
        candidates.append(
            SkillImportCandidate(
                path=directory.path,
                name=name,
                description=description,
                files=directory.files,
                bytes=directory.bytes,
                warning=warning,
            )
        )
    return SkillImportCandidates(
        commit=commit.sha,
        candidates=candidates,
        candidates_total=len(skill_directories),
    )


# --- the import ---------------------------------------------------------------


def imported_tree_of(version: SkillVersion) -> ImportedTree:
    source = import_source_of(version)
    return ImportedTree(
        source["tree_sha"],
        frozenset(
            (left_out["path"], left_out["size"], left_out["reason"])
            for left_out in source["excluded"]
        ),
    )


@dataclass(frozen=True)
class PreparedUpstreamCheck:
    """What is settled before GitHub is read, as plain values: the database
    connection is given back while reading."""

    skill_id: uuid.UUID
    skill_slug: str
    source: ImportSource
    imported: SkillUpstreamCheckImported
    checked_by: SkillUpstreamCheckActor


def stored_import_source(stored_source: dict) -> ImportSource:
    """The source an import recorded in its version's provenance, as the
    request that would read it again."""
    owner, _, repo = stored_source["source"].partition("/")
    return ImportSource(
        owner=owner,
        repo=repo,
        ref=stored_source["ref"],
        path=posixpath.dirname(stored_source["skill_path"]) or REPOSITORY_ROOT,
    )


def _ensure_import_enabled() -> None:
    if not settings.SKILLS_IMPORT_ENABLED:
        raise ForbiddenError(
            "Importing skills is turned off on this server",
            error_code="skills_import_disabled",
        )


def build_receipt(
    status: Literal["created", "new_version", "unchanged"],
    skill: Skill,
    version: SkillVersion,
    warnings: list[str],
    diff_from_version: int | None,
) -> SkillImportReceipt:
    source = import_source_of(version)
    outbound_urls, outbound_urls_total = extract_outbound_urls(version.files)
    shell_commands, shell_commands_total = extract_shell_commands(version.files)
    return SkillImportReceipt(
        status=status,
        skill={"slug": skill.slug, "name": skill.name},
        version=version.version,
        commit=source["commit"],
        tree_sha=source["tree_sha"],
        files=len(version.files),
        bytes=sum(entry_size(entry) for entry in version.files),
        binary_files=sum(is_binary(entry) for entry in version.files),
        incomplete=source["incomplete"],
        excluded=source["excluded"],
        license=source["license"],
        warnings=warnings,
        outbound_urls=outbound_urls,
        outbound_urls_total=outbound_urls_total,
        shell_commands=shell_commands,
        shell_commands_total=shell_commands_total,
        diff_from_version=diff_from_version,
    )


class SkillImportService:
    """The database side of an import, on either side of the GitHub phase:
    `prepare` before it, `land` after it."""

    def __init__(self, db: AsyncSession):
        self.skills = SkillService(db)

    async def prepare(
        self, workspace_id: uuid.UUID, user_id: uuid.UUID, request: SkillImportRequest
    ) -> PreparedImport:
        """Refuses what can be refused without GitHub and reads what the
        GitHub phase needs to know about this workspace."""
        _ensure_import_enabled()
        source = parse_import_source(request.source, request.path, request.ref)
        spend_import_call(user_id)
        prepared = PreparedImport(
            source=source,
            exclude=request.exclude or [],
            requested_slug=request.slug or None,
        )
        if source.path is None:
            return prepared
        origin = skill_origin(source)
        existing = await self.skills.repo.get_detail_by_origin(workspace_id, origin)
        if existing is None:
            if prepared.requested_slug:
                await self._refuse_slug_of_another_skill(
                    workspace_id, prepared.requested_slug, source
                )
            return prepared
        ensure_import_may_land_on(existing, origin, source.owner)
        newest_imported = newest_imported_version(existing)
        return replace(
            prepared,
            stored_slug=existing.slug,
            already_imported=newest_imported and imported_tree_of(newest_imported),
        )

    async def land(
        self,
        workspace_id: uuid.UUID,
        user_id: uuid.UUID,
        prepared: PreparedImport,
        upstream: SkillImportCandidates | UpstreamUnchanged | FetchedSkill,
    ) -> tuple[SkillImportReceipt | SkillImportCandidates, bool]:
        """Returns (the candidates or the receipt, whether a draft was
        written)."""
        if isinstance(upstream, SkillImportCandidates):
            return upstream, False
        source = prepared.source
        origin = skill_origin(source)
        if isinstance(upstream, UpstreamUnchanged):
            receipt = await self._receipt_of_stored_import(workspace_id, origin)
            await self._forget_upstream_check(workspace_id, receipt.skill.slug)
            return receipt, False

        skill_directory, manifest = source.path, upstream.manifest
        slug = (
            prepared.stored_slug
            or prepared.requested_slug
            or derive_slug(manifest.name, skill_directory)
        )
        if slug is None:
            raise ValidationError(
                f"No slug can be made from the name {manifest.name}; pass slug",
                error_code="slug_not_derivable",
            )
        if prepared.stored_slug is None:
            await self._refuse_slug_of_another_skill(workspace_id, slug, source)
        file_bytes = upstream.file_bytes
        excluded = describe_left_out(
            upstream.plan.left_out,
            icon_paths(_utf8_or_none(file_bytes.get(OPENAI_SIDECAR_PATH))),
        )
        skill, version = await self.skills.land_imported_draft(
            workspace_id,
            slug,
            [
                SkillFile(
                    path=path,
                    content_base64=base64.b64encode(data).decode("ascii"),
                    executable=upstream.plan.kept[path].executable,
                )
                for path, data in file_bytes.items()
            ],
            user_id,
            origin=origin,
            source={
                "source_type": "github",
                "source": f"{source.owner}/{source.repo}",
                "source_url": github_tree_url(
                    source, upstream.commit_sha, skill_directory
                ),
                "ref": source.ref,
                "ref_kind": upstream.ref_kind,
                "commit": upstream.commit_sha,
                "skill_path": path_in_repository(skill_directory, MANIFEST_PATH),
                "skill_name": manifest.name,
                "tree_sha": upstream.tree_sha,
                "license": {
                    "declared": manifest.license,
                    "files": license_file_paths(file_bytes),
                    "repo_spdx": upstream.repository_spdx_id,
                },
                "imported_at": datetime.now(timezone.utc).isoformat(),
                "incomplete": bool(excluded),
                "excluded": excluded,
            },
        )
        await self._forget_upstream_check(workspace_id, skill.slug)
        # A version that exists, never a discarded number. None for a new
        # skill, whose first version is not 1 when it took over an emptied slug.
        diff_from_version = (
            version.base_version
            or await self.skills.versions.newest_version_below(
                skill.id, version.version
            )
        )
        return (
            build_receipt(
                "created" if diff_from_version is None else "new_version",
                skill,
                version,
                manifest.warnings,
                diff_from_version,
            ),
            True,
        )

    async def _forget_upstream_check(self, workspace_id: uuid.UUID, slug: str) -> None:
        """An answer given before this import no longer describes the skill:
        it reads as never checked until someone asks again."""
        await self.skills.store_upstream_check(workspace_id, slug, None)

    async def prepare_upstream_check(
        self, workspace_id: uuid.UUID, user: User, skill_slug: str
    ) -> PreparedUpstreamCheck:
        """Refuses what can be refused without GitHub. A call of the import
        budget is spent only by a check that goes on to read GitHub."""
        _ensure_import_enabled()
        skill = await self.skills.repo.get_detail_by_slug(workspace_id, skill_slug)
        if skill is None:
            raise ResourceNotFoundError("Skill not found")
        newest_imported = newest_imported_version(skill)
        if newest_imported is None:
            raise ValidationError(
                f"Skill {skill.slug} was not imported from GitHub",
                error_code="not_imported",
            )
        if skill.archived_at is not None:
            raise ValidationError(
                f"Skill {skill.slug} is archived; unarchive it before checking "
                "it for updates",
                error_code="skill_archived",
            )
        stored_source = import_source_of(newest_imported)
        if stored_source["ref_kind"] == "commit":
            raise ValidationError(
                f"Skill {skill.slug} was imported from a commit id, which never "
                "moves; import it again from a branch or tag to follow the source",
                error_code="fixed_commit",
            )
        spend_import_call(user.id)
        return PreparedUpstreamCheck(
            skill_id=skill.id,
            skill_slug=skill.slug,
            source=stored_import_source(stored_source),
            imported=SkillUpstreamCheckImported(
                commit=stored_source["commit"],
                tree_sha=stored_source["tree_sha"],
                version=newest_imported.version,
            ),
            checked_by=SkillUpstreamCheckActor(user_id=user.id, user_name=user.name),
        )

    async def record_upstream_check(
        self,
        prepared: PreparedUpstreamCheck,
        upstream: UpstreamTip | SourceGone,
    ) -> SkillUpstreamCheckRead:
        """Stores the answer whole, so of two checks at once the skill keeps
        one of them and never a mix. 409 `upstream_check_superseded`, storing
        nothing, when the skill changed under the check."""
        if isinstance(upstream, SourceGone):
            outcome = {
                "result": "source_gone",
                "upstream": None,
                "gone_reason": upstream.reason,
                "candidates": list(upstream.candidates),
            }
        else:
            is_as_imported = upstream.tree_sha == prepared.imported.tree_sha
            outcome = {
                "result": "up_to_date" if is_as_imported else "update_available",
                "upstream": SkillUpstreamCheckUpstream(
                    commit=upstream.commit_sha, tree_sha=upstream.tree_sha
                ),
                "gone_reason": None,
                "candidates": [],
            }
        check = SkillUpstreamCheckRead(
            checked_at=datetime.now(timezone.utc),
            checked_by=prepared.checked_by,
            imported=prepared.imported,
            **outcome,
        )
        await self.skills.store_upstream_check_if_current(
            prepared.skill_id,
            prepared.skill_slug,
            prepared.imported.version,
            check.model_dump(mode="json"),
        )
        return check

    async def _refuse_slug_of_another_skill(
        self, workspace_id: uuid.UUID, slug: str, source: ImportSource
    ) -> None:
        holder = await self.skills.repo.get_by_slug(workspace_id, slug)
        if holder is not None and holder.origin != skill_origin(source):
            raise import_slug_taken(slug, source.owner)

    async def _receipt_of_stored_import(
        self, workspace_id: uuid.UUID, origin: str
    ) -> SkillImportReceipt:
        skill = await self.skills.repo.get_detail_by_origin(workspace_id, origin)
        version = newest_imported_version(skill) if skill is not None else None
        if version is None:
            # `prepare` saw the import that GitHub then called unchanged.
            raise ConflictError(
                "The imported draft was discarded while this import was in "
                "flight; import the skill again",
                error_code=IMPORT_DRAFT_DISCARDED_ERROR_CODE,
            )
        await self.skills.versions.load_files([version])
        manifest = stored_manifest(version, skill)
        return build_receipt(
            "unchanged", skill, version, manifest.warnings if manifest else [], None
        )


def _utf8_or_none(file_bytes: bytes | None) -> str | None:
    try:
        return file_bytes.decode("utf-8") if file_bytes is not None else None
    except UnicodeDecodeError:
        return None
