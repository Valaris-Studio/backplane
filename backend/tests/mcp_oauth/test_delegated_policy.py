# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The delegated policy is the single list of what a remote MCP grant can do:
what the service is told to offer and what the routes enforce both come from
it, so the two cannot drift apart."""

from fastapi.routing import APIRoute

from app.routers.mcp_delegated import DelegatedRoute, router
from app.services.mcp_oauth import policy, scopes


def declared_operation(route: APIRoute):
    declared = [
        dependency.call.operation
        for dependency in route.dependant.dependencies
        if hasattr(dependency.call, "operation")
    ]
    assert len(declared) == 1, f"{route.path} must name exactly one operation"
    return declared[0]


def test_every_delegated_route_implements_exactly_one_policy_operation():
    routes = [route for route in router.routes if isinstance(route, APIRoute)]

    implemented = {declared_operation(route) for route in routes}

    assert implemented == set(policy.OPERATIONS)
    assert all(isinstance(route, DelegatedRoute) for route in routes)


CARD_WRITES = {"create_card", "update_card", "move_card", "add_card_participant"}


def test_only_notes_cards_and_decision_requests_are_written():
    writing = {
        declared_operation(route).name
        for route in router.routes
        if isinstance(route, APIRoute) and route.methods - {"GET", "HEAD"}
    }

    assert writing == {"create_note", "request_decision", *CARD_WRITES}
    assert policy.CREATE_NOTE.scope == scopes.NOTES_WRITE
    assert policy.REQUEST_DECISION.scope == scopes.DECISIONS_REQUEST
    assert {
        operation.name
        for operation in policy.OPERATIONS
        if operation.scope == scopes.CARDS_WRITE
    } == CARD_WRITES
    assert {
        operation.scope
        for operation in policy.OPERATIONS
        if operation.name not in {"create_note", "request_decision", *CARD_WRITES}
    } == {scopes.BOARDS_READ, scopes.RESOLUTION_READ, scopes.DECISIONS_REQUEST}


def test_decision_requests_stand_under_their_own_consent():
    decision_tools = {"request_decision", "get_decision_request"}

    assert {
        operation.name
        for operation in policy.OPERATIONS
        if operation.scope == scopes.DECISIONS_REQUEST
    } == decision_tools
    # Reading the center, or writing notes and cards, never carries it.
    assert not decision_tools & set(
        policy.allowed_operations(
            [
                scopes.BOARDS_READ,
                scopes.RESOLUTION_READ,
                scopes.NOTES_WRITE,
                scopes.CARDS_WRITE,
            ]
        )
    )
    # Any role may hold it: a viewer still reads the requests they were sent.
    assert scopes.DECISIONS_REQUEST not in scopes.WRITE_SCOPES


def test_the_resolution_center_is_read_under_its_own_consent():
    assert policy.GET_MY_RESOLUTION_CENTER.name == "get_my_resolution_center"
    assert policy.GET_MY_RESOLUTION_CENTER.scope == scopes.RESOLUTION_READ
    assert "get_my_resolution_center" not in policy.allowed_operations(
        [scopes.BOARDS_READ, scopes.NOTES_WRITE, scopes.CARDS_WRITE]
    )


def test_policy_names_are_unique_and_scopes_are_ones_a_person_can_consent_to():
    names = [operation.name for operation in policy.OPERATIONS]

    assert len(names) == len(set(names))
    assert {operation.scope for operation in policy.OPERATIONS} <= set(
        scopes.RESOURCE_SCOPES
    )


def test_operations_offered_follow_the_scopes_held():
    assert policy.allowed_operations([]) == []
    assert "create_note" not in policy.allowed_operations([scopes.BOARDS_READ])
    assert not CARD_WRITES & set(
        policy.allowed_operations([scopes.BOARDS_READ, scopes.NOTES_WRITE])
    )
    assert "create_note" not in policy.allowed_operations(
        [scopes.BOARDS_READ, scopes.CARDS_WRITE]
    )
    assert policy.allowed_operations(
        [
            scopes.BOARDS_READ,
            scopes.RESOLUTION_READ,
            scopes.DECISIONS_REQUEST,
            scopes.NOTES_WRITE,
            scopes.CARDS_WRITE,
        ]
    ) == [operation.name for operation in policy.OPERATIONS]
    # Staying connected is not an operation.
    assert policy.allowed_operations([scopes.OFFLINE_ACCESS]) == []
