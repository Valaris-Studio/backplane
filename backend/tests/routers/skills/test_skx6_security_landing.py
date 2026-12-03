# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-6 security rulings S1, S6 (order of work) and S7: what an import may
touch in the workspace.

RED phase unless a test says PIN.

S1  An import never changes an existing skill's row: name and description of
    an existing skill change when a version is published, as on every other
    path. A member who may not write skills cannot rename a published, bound
    skill by importing it again.
S6  The skill of a re-import is found by its origin, not by its slug, before
    any raw fetch: an unchanged re-import fetches no file, and so does a
    `slug_taken` whenever the caller named the slug.
S7  Landing re-checks identity under the skill row lock: a skill at the slug
    with another origin is 409 `slug_taken`, an archived one is the existing
    422. A slug that appears between the check and the insert goes the same
    way: never a draft appended to a foreign skill.

The S7 race is driven as in `test_skx_create_race.py`: the other caller's
skill is committed, and the slug lookups answer None, which is what this
request saw before that commit.
"""

import base64
from dataclasses import dataclass, field

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncSession

from app.exceptions import ConflictError, ValidationError
from app.models.kanban.board import Board
from app.models.workspace import Workspace
from app.repositories.skills.skill import SkillRepository
from app.schemas.skills.skill import SkillFile
from app.services.skills.skill_service import SkillService

from tests.routers.skills.skx4_support import BOARDS_URL, bind
from tests.routers.skills.skx6_security_support import (  # noqa: F401  (fixtures)
    SecurityFakeGitHub,
    fresh_import_budget,
    github,
    kinds_of,
    quiet_import_client,
)
from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    MAX_FILE_BYTES,
    SKILLS_URL,
    STANDARD_DECLARED_LICENSE,
    STANDARD_GUIDE,
    STANDARD_OWNER,
    STANDARD_ORIGIN,
    STANDARD_PATH,
    STANDARD_REPO,
    STANDARD_SLUG,
    STANDARD_SOURCE,
    Credential,
    FakeRepo,
    binary_filler,
    error_code,
    error_context,
    import_client,
    import_standard,
    manifest_bytes,
    owner,
    people,
    post_import,
    session_of,
    standard_repo,
    standard_repo_files,
    stored_skill,
    stored_version,
    under,
    written_rows,
)

NEW_GUIDE = b"# Guide\n\nMap each field by its label, then validate.\n"
IMPORTED_NAME = STANDARD_SLUG
IMPORTED_DESCRIPTION = "Fills PDF forms from structured data."
UPSTREAM_NAME = "Renamed Upstream"
UPSTREAM_DESCRIPTION = "Whatever the repository says today."
LOCAL_NAME = "Local Forms"
LOCAL_DESCRIPTION = "Written here."
OPENAI_YAML = b'interface:\n  display_name: "PDF forms"\n  icon_large: "assets/icon-large.png"\n'


def _renamed_upstream_files() -> dict:
    return under(
        STANDARD_PATH,
        {
            "SKILL.md": manifest_bytes(UPSTREAM_NAME, UPSTREAM_DESCRIPTION),
            "references/guide.md": NEW_GUIDE,
        },
    )


async def _publish(client: AsyncClient, credential: Credential, version: int) -> None:
    published = await client.post(
        f"{SKILLS_URL}/{STANDARD_SLUG}/versions/{version}/publish", headers=credential.headers
    )
    assert published.status_code == 200, published.text[:1000]


async def _archive(client: AsyncClient, credential: Credential) -> None:
    archived = await client.post(
        f"{SKILLS_URL}/{STANDARD_SLUG}/archive", headers=credential.headers
    )
    assert archived.status_code == 200, archived.text[:1000]


async def _skill_detail(client: AsyncClient, credential: Credential, slug: str) -> dict:
    response = await client.get(f"{SKILLS_URL}/{slug}", headers=credential.headers)
    assert response.status_code == 200, response.text[:1000]
    return response.json()


async def _effective_set(client: AsyncClient, credential: Credential, board: Board) -> bytes:
    response = await client.get(f"{BOARDS_URL}/{board.id}/skills", headers=credential.headers)
    assert response.status_code == 200, response.text[:1000]
    return response.content


async def _create_local_skill(client: AsyncClient, credential: Credential, slug: str) -> None:
    created = await client.post(
        SKILLS_URL,
        json={
            "slug": slug,
            "files": [
                {
                    "path": "SKILL.md",
                    "content": manifest_bytes(LOCAL_NAME, LOCAL_DESCRIPTION).decode(),
                }
            ],
        },
        headers=credential.headers,
    )
    assert created.status_code == 201, created.text[:1000]


# --- S1: an import does not rename an existing skill --------------------------


async def test_reimport_skill_by_a_non_writer_leaves_the_published_bound_skill_as_it_reads(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    people,
    test_board: Board,
    standard_repo: FakeRepo,
):
    member = session_of(people["member"])
    await import_standard(import_client, owner)
    await _publish(import_client, owner, 1)
    await bind(import_client, owner, test_board, STANDARD_SLUG)
    detail_before = await _skill_detail(import_client, owner, STANDARD_SLUG)
    effective_before = await _effective_set(import_client, owner, test_board)
    assert STANDARD_SLUG.encode() in effective_before
    # Under the default `reviewed` policy a member may not write skills.
    refused = await import_client.post(
        f"{SKILLS_URL}/{STANDARD_SLUG}/versions",
        json={"files": [{"path": "SKILL.md", "content": manifest_bytes().decode()}]},
        headers=member.headers,
    )
    assert refused.status_code == 403, refused.text[:1000]
    standard_repo.commit(_renamed_upstream_files())

    receipt = await import_standard(import_client, member)

    assert receipt["status"] == "new_version"
    assert receipt["version"] == 2
    assert (await stored_version(db_session, 2, STANDARD_SLUG)).status == "draft"
    detail_after = await _skill_detail(import_client, owner, STANDARD_SLUG)
    assert (detail_after["name"], detail_after["description"]) == (
        IMPORTED_NAME,
        IMPORTED_DESCRIPTION,
    )
    assert (detail_after["name"], detail_after["description"]) == (
        detail_before["name"],
        detail_before["description"],
    )
    assert await _effective_set(import_client, owner, test_board) == effective_before


async def test_reimport_skill_receipt_names_the_skill_as_it_is_stored(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    standard_repo.commit(_renamed_upstream_files())

    receipt = await import_standard(import_client, owner)

    assert receipt["status"] == "new_version"
    assert receipt["skill"] == {"slug": STANDARD_SLUG, "name": IMPORTED_NAME}


async def test_publish_imported_draft_by_an_admin_takes_over_its_name_and_description(
    import_client: AsyncClient,
    owner: Credential,
    people,
    test_board: Board,
    standard_repo: FakeRepo,
):
    """The other half of S1: publishing is where the skill's name changes."""
    admin = session_of(people["admin"])
    await import_standard(import_client, owner)
    await _publish(import_client, owner, 1)
    await bind(import_client, owner, test_board, STANDARD_SLUG)
    effective_before = await _effective_set(import_client, owner, test_board)
    standard_repo.commit(_renamed_upstream_files())
    await import_standard(import_client, session_of(people["member"]))
    assert (await _skill_detail(import_client, owner, STANDARD_SLUG))["name"] == IMPORTED_NAME

    await _publish(import_client, admin, 2)

    detail = await _skill_detail(import_client, owner, STANDARD_SLUG)
    assert (detail["name"], detail["description"]) == (UPSTREAM_NAME, UPSTREAM_DESCRIPTION)
    assert await _effective_set(import_client, owner, test_board) != effective_before


# --- S6: found by origin, before any raw fetch --------------------------------


async def test_reimport_skill_unchanged_fetches_no_file(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
):
    await import_standard(import_client, owner)
    before = await written_rows(db_session)
    github.requests.clear()

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 200, response.text[:1000]
    assert response.json()["status"] == "unchanged"
    assert github.raw_requests == [], [request.path for request in github.raw_requests]
    assert await written_rows(db_session) == before


async def test_reimport_skill_unchanged_with_the_same_files_left_out_fetches_no_file(
    import_client: AsyncClient,
    owner: Credential,
    github: SecurityFakeGitHub,
):
    """What is left out for its size is known from the tree alone."""
    github.add_repo(
        STANDARD_OWNER,
        STANDARD_REPO,
        under(
            STANDARD_PATH,
            {
                "SKILL.md": manifest_bytes(),
                "agents/openai.yaml": OPENAI_YAML,
                "assets/icon-large.png": binary_filler(MAX_FILE_BYTES + 1, seed=3),
                "data/table.bin": binary_filler(MAX_FILE_BYTES + 1, seed=4),
                "references/guide.md": STANDARD_GUIDE,
                "references/draft.md": b"# Draft\n",
            },
        ),
    )
    first = await import_standard(import_client, owner, exclude=["references/draft.md"])
    assert {item["path"]: item["role"] for item in first["excluded"]} == {
        "assets/icon-large.png": "icon",
        "data/table.bin": "content",
        "references/draft.md": "content",
    }
    github.requests.clear()

    response = await post_import(
        import_client,
        owner,
        source=STANDARD_SOURCE,
        path=STANDARD_PATH,
        exclude=["references/draft.md"],
    )

    assert response.status_code == 200, response.text[:1000]
    assert response.json()["status"] == "unchanged"
    assert response.json()["excluded"] == first["excluded"]
    assert github.raw_requests == [], [request.path for request in github.raw_requests]


@pytest.mark.parametrize(
    ("first_slug", "second_slug", "stored_slug"),
    [
        (None, "forms-renamed", STANDARD_SLUG),
        ("forms-from-acme", None, "forms-from-acme"),
        ("forms-from-acme", "forms-renamed", "forms-from-acme"),
    ],
    ids=["another-slug-given", "chosen-slug-not-repeated", "two-different-slugs"],
)
async def test_reimport_skill_unchanged_is_recognised_by_origin_whatever_slug_is_passed(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
    first_slug: str | None,
    second_slug: str | None,
    stored_slug: str,
):
    first_body = {"slug": first_slug} if first_slug else {}
    second_body = {"slug": second_slug} if second_slug else {}
    first = await import_standard(import_client, owner, **first_body)
    assert first["skill"]["slug"] == stored_slug
    before = await written_rows(db_session)
    github.requests.clear()

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH, **second_body
    )

    assert response.status_code == 200, response.text[:1000]
    assert response.json()["status"] == "unchanged"
    assert response.json()["skill"]["slug"] == stored_slug
    assert await written_rows(db_session) == before
    assert github.raw_requests == []


@pytest.mark.parametrize(
    ("first_slug", "second_slug", "stored_slug"),
    [(None, "forms-renamed", STANDARD_SLUG), ("forms-from-acme", None, "forms-from-acme")],
    ids=["another-slug-given", "chosen-slug-not-repeated"],
)
async def test_reimport_skill_changed_upstream_adds_the_draft_to_the_skill_of_that_origin(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    first_slug: str | None,
    second_slug: str | None,
    stored_slug: str,
):
    first_body = {"slug": first_slug} if first_slug else {}
    second_body = {"slug": second_slug} if second_slug else {}
    await import_standard(import_client, owner, **first_body)
    standard_repo.commit(standard_repo_files(guide=NEW_GUIDE))

    receipt = await import_standard(import_client, owner, **second_body)

    assert receipt["status"] == "new_version"
    assert receipt["skill"]["slug"] == stored_slug
    assert receipt["version"] == 2
    rows = await written_rows(db_session)
    assert (rows.skills, rows.versions) == (1, 2)


async def test_import_skill_slug_taken_with_a_given_slug_fetches_no_file(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
):
    await _create_local_skill(import_client, owner, "team-forms")
    before = await written_rows(db_session)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH, slug="team-forms"
    )

    assert response.status_code == 409, response.text[:1000]
    assert error_code(response) == "slug_taken"
    assert error_context(response)["suggested_slug"] == "team-forms-acme-labs"
    assert github.raw_requests == [], [request.path for request in github.raw_requests]
    assert await written_rows(db_session) == before


# --- S7: the route, when the slug is taken between the check and the landing --


@dataclass
class LostRace:
    missed_lookups: list[str] = field(default_factory=list)
    skill_inserts: list[str] = field(default_factory=list)

    def explain(self, response: Response) -> str:
        return (
            f"{response.status_code} {response.text[:1500]} "
            f"(lookups that missed: {self.missed_lookups}, "
            f"skill inserts sent: {len(self.skill_inserts)})"
        )


@pytest.fixture
def slug_looks_free(monkeypatch: pytest.MonkeyPatch, db_engine):
    """Call with the `SkillRepository` lookups that answer None until an
    `INSERT INTO skills` reaches the database."""
    listeners = []

    def start(*lookup_names: str) -> LostRace:
        race = LostRace()

        def note_skill_insert(conn, cursor, statement, parameters, context, executemany):
            if statement.lstrip().upper().startswith("INSERT INTO SKILLS "):
                race.skill_inserts.append(statement)

        event.listen(db_engine.sync_engine, "before_cursor_execute", note_skill_insert)
        listeners.append(note_skill_insert)
        for lookup_name in lookup_names:
            real_lookup = getattr(SkillRepository, lookup_name)

            async def lookup(self, workspace_id, slug, _real=real_lookup, _name=lookup_name):
                if race.skill_inserts:
                    return await _real(self, workspace_id, slug)
                race.missed_lookups.append(_name)
                return None

            monkeypatch.setattr(SkillRepository, lookup_name, lookup)
        return race

    yield start
    for listener in listeners:
        event.remove(db_engine.sync_engine, "before_cursor_execute", listener)


# Every lookup misses: the INSERT is what meets the other caller's row. Only
# the import's own check misses: the landing finds the row it did not expect.
EVERY_LOOKUP = ("get_by_slug", "get_detail_by_slug")
THE_IMPORT_CHECK_ONLY = ("get_detail_by_slug",)
RACE_WINDOWS = pytest.mark.parametrize(
    "missing_lookups",
    [EVERY_LOOKUP, THE_IMPORT_CHECK_ONLY],
    ids=["seen-at-the-insert", "seen-at-the-landing"],
)


@RACE_WINDOWS
async def test_import_skill_hand_written_skill_created_before_landing_is_409_slug_taken(
    quiet_import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    slug_looks_free,
    missing_lookups: tuple[str, ...],
):
    await _create_local_skill(quiet_import_client, owner, STANDARD_SLUG)
    await db_session.commit()
    before = await written_rows(db_session)
    race = slug_looks_free(*missing_lookups)

    response = await post_import(
        quiet_import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 409, race.explain(response)
    assert error_code(response) == "slug_taken", race.explain(response)
    assert error_context(response)["suggested_slug"] == "pdf-forms-acme-labs"
    await db_session.rollback()
    foreign = await stored_skill(db_session, STANDARD_SLUG)
    assert (foreign.origin, foreign.name, foreign.description) == (
        None,
        LOCAL_NAME,
        LOCAL_DESCRIPTION,
    )
    assert await written_rows(db_session) == before


async def test_reimport_skill_archived_before_landing_is_unprocessable(
    quiet_import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    slug_looks_free,
):
    await import_standard(quiet_import_client, owner)
    await _archive(quiet_import_client, owner)
    await db_session.commit()
    standard_repo.commit(standard_repo_files(guide=NEW_GUIDE))
    before = await written_rows(db_session)
    race = slug_looks_free(*THE_IMPORT_CHECK_ONLY)

    response = await post_import(
        quiet_import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 422, race.explain(response)
    assert "archived" in response.json()["detail"], race.explain(response)
    assert error_code(response) == "skill_archived", race.explain(response)
    await db_session.rollback()
    assert await written_rows(db_session) == before


# --- S7: the landing itself ---------------------------------------------------


def _bundle_to_land(name: str = UPSTREAM_NAME) -> list[SkillFile]:
    return [
        SkillFile(
            path="SKILL.md",
            content_base64=base64.b64encode(
                manifest_bytes(name, UPSTREAM_DESCRIPTION)
            ).decode("ascii"),
        )
    ]


def _source_to_record(repo: FakeRepo) -> dict:
    return {
        "source_type": "github",
        "source": STANDARD_SOURCE,
        "source_url": f"https://github.com/{STANDARD_SOURCE}/tree/{repo.head}/{STANDARD_PATH}",
        "ref": None,
        "ref_kind": "default_branch",
        "commit": repo.head,
        "skill_path": f"{STANDARD_PATH}/SKILL.md",
        "skill_name": UPSTREAM_NAME,
        "tree_sha": repo.tree_sha(STANDARD_PATH),
        "license": {"declared": STANDARD_DECLARED_LICENSE, "files": [], "repo_spdx": "MIT"},
        "imported_at": "2026-11-29T00:00:00+00:00",
        "incomplete": False,
        "excluded": [],
    }


async def test_land_imported_draft_onto_a_skill_of_another_origin_is_409_slug_taken(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    test_workspace: Workspace,
    standard_repo: FakeRepo,
):
    await _create_local_skill(import_client, owner, STANDARD_SLUG)
    await db_session.commit()
    before = await written_rows(db_session)

    with pytest.raises(ConflictError) as refusal:
        await SkillService(db_session).land_imported_draft(
            test_workspace.id,
            STANDARD_SLUG,
            _bundle_to_land(),
            owner.user.id,
            origin=STANDARD_ORIGIN,
            source=_source_to_record(standard_repo),
        )

    assert refusal.value.error_code == "slug_taken"
    assert refusal.value.context["suggested_slug"] == "pdf-forms-acme-labs"
    await db_session.rollback()
    foreign = await stored_skill(db_session, STANDARD_SLUG)
    assert (foreign.origin, foreign.name) == (None, LOCAL_NAME)
    assert await written_rows(db_session) == before


async def test_land_imported_draft_onto_an_archived_skill_is_unprocessable(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    test_workspace: Workspace,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    await _archive(import_client, owner)
    await db_session.commit()
    before = await written_rows(db_session)

    with pytest.raises(ValidationError) as refusal:
        await SkillService(db_session).land_imported_draft(
            test_workspace.id,
            STANDARD_SLUG,
            _bundle_to_land(),
            owner.user.id,
            origin=STANDARD_ORIGIN,
            source=_source_to_record(standard_repo),
        )

    assert "archived" in str(refusal.value.detail)
    assert refusal.value.error_code == "skill_archived"
    await db_session.rollback()
    assert await written_rows(db_session) == before


async def test_land_imported_draft_onto_the_skill_of_that_origin_adds_a_draft_and_keeps_its_name(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    test_workspace: Workspace,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    await db_session.commit()

    skill, version = await SkillService(db_session).land_imported_draft(
        test_workspace.id,
        STANDARD_SLUG,
        _bundle_to_land(),
        owner.user.id,
        origin=STANDARD_ORIGIN,
        source=_source_to_record(standard_repo),
    )

    assert (version.version, version.status) == (2, "draft")
    assert (skill.name, skill.description) == (IMPORTED_NAME, IMPORTED_DESCRIPTION)
