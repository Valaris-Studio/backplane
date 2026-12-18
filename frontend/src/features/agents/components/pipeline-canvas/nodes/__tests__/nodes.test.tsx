// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeAll, describe, expect, it, vi } from "vitest";
import { fireEvent } from "@testing-library/react";
import { ReactFlowProvider, type NodeProps } from "@xyflow/react";
import { renderWithProviders, screen, userEvent } from "@/test/test-utils";
import {
  CanvasActionsProvider,
  type CanvasActions,
} from "../../CanvasActionsContext";
import type {
  RoleNodeData,
  RunnerLaneNodeData,
  UnboundLaneNodeData,
} from "../../canvasTypes";
import type { StageNodeData } from "@/features/agents/utils/lifecycle-graph-layout";
import { RunnerLaneNode } from "../RunnerLaneNode";
import { UnboundLaneNode } from "../UnboundLaneNode";
import { RoleNode } from "../RoleNode";
import { LifecycleStepNode } from "../LifecycleStepNode";
import { LEGIBLE_ZOOM } from "../../openingViewport";

// React Flow measures via ResizeObserver, absent in jsdom — stub it.
beforeAll(() => {
  if (!("ResizeObserver" in globalThis)) {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }
});

// Custom nodes render <Handle>, which needs the React Flow store — wrap in a
// provider. The CanvasActionsProvider lets us assert handler wiring with spies.
function renderNode(ui: React.ReactElement, actions: CanvasActions = {}) {
  return renderWithProviders(
    <ReactFlowProvider>
      <CanvasActionsProvider actions={actions}>{ui}</CanvasActionsProvider>
    </ReactFlowProvider>,
  );
}

// NodeProps carries many fields React Flow injects at runtime; nodes only read
// `id` + `data`, so a minimal shape (cast through unknown) keeps the tests focused.
function nodeProps<T extends Record<string, unknown>>(id: string, data: T): NodeProps {
  return { id, data } as unknown as NodeProps;
}

function runnerData(over: Partial<RunnerLaneNodeData> = {}): RunnerLaneNodeData {
  return {
    agentId: "agent-1",
    agentName: "frogger",
    liveness: "alive",
    working: false,
    claimsAllRoles: false,
    roleCount: 3,
    ...over,
  };
}

function roleData(over: Partial<RoleNodeData> = {}): RoleNodeData {
  return {
    role: "reviewer",
    stageIndex: 1,
    laneId: "lane-agent-1",
    agentId: "agent-1",
    hasStrand: false,
    hasDangling: false,
    missingFailureFallback: false,
    wakes: [],
    handsTo: [],
    expanded: false,
    working: false,
    errorCount: 0,
    unbound: false,
    ...over,
  };
}

function stepData(over: Partial<StageNodeData> = {}): StageNodeData & { roleNodeId: string } {
  return {
    label: "review",
    kind: "llm",
    producesDecision: false,
    terminal: false,
    strand: false,
    missingFailureFallback: false,
    roleNodeId: "lane-agent-1::reviewer",
    ...over,
  };
}

describe("RunnerLaneNode", () => {
  it("shows the runner name and an alive liveness state", () => {
    renderNode(<RunnerLaneNode {...nodeProps("lane-agent-1", runnerData())} />);
    expect(screen.getByText("frogger")).toBeInTheDocument();
    expect(screen.getByText(/alive/i).closest("[data-status]")).toHaveAttribute("data-status", "idle");
  });

  it("says a working runner is in flight with the live lamp and a word, without a looping animation", () => {
    const { container } = renderNode(
      <RunnerLaneNode {...nodeProps("lane-agent-1", runnerData({ working: true }))} />,
    );
    expect(screen.getByText(/in flight/i).closest("[data-status]")).toHaveAttribute("data-status", "live");
    expect(container.querySelector(".animate-pulse")).toBeNull();
  });

  it("shows the role count", () => {
    renderNode(<RunnerLaneNode {...nodeProps("lane-agent-1", runnerData({ roleCount: 4 }))} />);
    expect(screen.getByText("4")).toBeInTheDocument();
  });

  it("shows an 'any role' chip only when claimsAllRoles", () => {
    const { rerender } = renderNode(
      <RunnerLaneNode {...nodeProps("lane-agent-1", runnerData({ claimsAllRoles: false }))} />,
    );
    expect(screen.queryByText(/any role/i)).not.toBeInTheDocument();
    rerender(
      <ReactFlowProvider>
        <CanvasActionsProvider actions={{}}>
          <RunnerLaneNode {...nodeProps("lane-agent-1", runnerData({ claimsAllRoles: true }))} />
        </CanvasActionsProvider>
      </ReactFlowProvider>,
    );
    expect(screen.getByText(/any role/i)).toBeInTheDocument();
  });

  it("names the lane with its runner and its state, so alive, offline and in flight differ in words", () => {
    const { rerender } = renderNode(
      <RunnerLaneNode {...nodeProps("lane-agent-1", runnerData({ liveness: "alive" }))} />,
    );
    expect(screen.getByRole("group", { name: /frogger.*alive.*3 roles/i })).toBeInTheDocument();

    const rerenderWith = (data: RunnerLaneNodeData) =>
      rerender(
        <ReactFlowProvider>
          <CanvasActionsProvider actions={{}}>
            <RunnerLaneNode {...nodeProps("lane-agent-1", data)} />
          </CanvasActionsProvider>
        </ReactFlowProvider>,
      );
    rerenderWith(runnerData({ liveness: "offline" }));
    expect(screen.getByRole("group", { name: /frogger.*offline/i })).toBeInTheDocument();
    rerenderWith(runnerData({ working: true }));
    expect(screen.getByRole("group", { name: /frogger.*in flight/i })).toBeInTheDocument();
  });

  it("is a labelled group on a quiet surface step, never a box around the role boxes", () => {
    renderNode(<RunnerLaneNode {...nodeProps("lane-agent-1", runnerData())} />);
    const lane = screen.getByRole("group", { name: /frogger/i });
    expect(lane).toHaveClass("bg-surface-1");
    expect(lane.className).not.toMatch(/(^|\s)border(\s|$|-dashed)/);
  });

  it("reflects an offline liveness state", () => {
    renderNode(<RunnerLaneNode {...nodeProps("lane-agent-1", runnerData({ liveness: "offline" }))} />);
    expect(screen.getByText(/offline/i).closest("[data-status]")).toHaveAttribute("data-status", "idle");
  });

  it("calls onLaunchRunner and onEditRoles from the header buttons", () => {
    const onLaunchRunner = vi.fn();
    const onEditRoles = vi.fn();
    renderNode(
      <RunnerLaneNode {...nodeProps("lane-agent-1", runnerData())} />,
      { onLaunchRunner, onEditRoles },
    );
    fireEvent.click(screen.getByRole("button", { name: /launch/i }));
    fireEvent.click(screen.getByRole("button", { name: /edit roles/i }));
    expect(onLaunchRunner).toHaveBeenCalledWith("agent-1");
    expect(onEditRoles).toHaveBeenCalledWith("agent-1");
  });
});

describe("UnboundLaneNode", () => {
  it("shows the unbound-roles warning and count", () => {
    renderNode(
      <UnboundLaneNode {...nodeProps("lane-unbound", { roleCount: 2 } as UnboundLaneNodeData)} />,
    );
    expect(screen.getByText(/no runner|sin runner|unbound/i)).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
  });

  it("names the unbound lane with its state and how many roles wait in it", () => {
    renderNode(
      <UnboundLaneNode {...nodeProps("lane-unbound", { roleCount: 2 } as UnboundLaneNodeData)} />,
    );
    const lane = screen.getByRole("group", { name: /roles without a runner.*2 roles/i });
    // A quiet surface step, not a dashed box around the role boxes.
    expect(lane).toHaveClass("bg-surface-1");
    expect(lane.className).not.toMatch(/(^|\s)border(\s|$|-dashed)/);
  });
});

describe("RoleNode", () => {
  it("renders the role name", () => {
    renderNode(<RoleNode {...nodeProps("lane-agent-1::reviewer", roleData())} />);
    expect(screen.getByText("reviewer")).toBeInTheDocument();
  });

  it("shows a strand badge when hasStrand", () => {
    renderNode(<RoleNode {...nodeProps("lane-agent-1::reviewer", roleData({ hasStrand: true }))} />);
    // The node's own name also says it, so target the marker drawn on the card.
    expect(screen.getByRole("img", { name: /dead-end|strand/i })).toBeInTheDocument();
  });

  it("shows a missing-failure-fallback badge", () => {
    renderNode(
      <RoleNode
        {...nodeProps("lane-agent-1::reviewer", roleData({ missingFailureFallback: true }))}
      />,
    );
    expect(screen.getByRole("img", { name: /on_failure|fallback/i })).toBeInTheDocument();
  });

  it("renders wakes and handsTo chips", () => {
    renderNode(
      <RoleNode
        {...nodeProps(
          "lane-agent-1::reviewer",
          roleData({ wakes: ["planner"], handsTo: ["review"] }),
        )}
      />,
    );
    expect(screen.getByText(/wakes:\s*planner/i)).toBeInTheDocument();
    expect(screen.getByText(/→\s*review/)).toBeInTheDocument();
  });

  it("shows an errorCount badge when errors exist", () => {
    renderNode(<RoleNode {...nodeProps("lane-agent-1::reviewer", roleData({ errorCount: 3 }))} />);
    expect(screen.getByText("3")).toBeInTheDocument();
  });

  it("calls onToggleRole with the node id on the chevron click", () => {
    const onToggleRole = vi.fn();
    renderNode(<RoleNode {...nodeProps("lane-agent-1::reviewer", roleData())} />, { onToggleRole });
    fireEvent.click(screen.getByRole("button", { name: /expand|collapse/i }));
    expect(onToggleRole).toHaveBeenCalledWith("lane-agent-1::reviewer");
  });

  it("calls onSelectRole with the node id on header click", () => {
    const onSelectRole = vi.fn();
    renderNode(<RoleNode {...nodeProps("lane-agent-1::reviewer", roleData())} />, { onSelectRole });
    fireEvent.click(screen.getByText("reviewer"));
    expect(onSelectRole).toHaveBeenCalledWith("lane-agent-1::reviewer");
  });

  it("calls onFocusRole from the focus button", () => {
    const onFocusRole = vi.fn();
    renderNode(<RoleNode {...nodeProps("lane-agent-1::reviewer", roleData())} />, { onFocusRole });
    fireEvent.click(screen.getByRole("button", { name: /focus/i }));
    expect(onFocusRole).toHaveBeenCalledWith("lane-agent-1::reviewer");
  });

  it("renders a bind-runner affordance ONLY when the role is unbound", () => {
    const { rerender } = renderNode(
      <RoleNode {...nodeProps("lane-agent-1::reviewer", roleData({ unbound: false }))} />,
    );
    // A bound role (inside a runner lane) shows no bind affordance.
    expect(screen.queryByRole("button", { name: /bind a runner/i })).not.toBeInTheDocument();
    rerender(
      <ReactFlowProvider>
        <CanvasActionsProvider actions={{}}>
          <RoleNode {...nodeProps("unbound::reviewer", roleData({ unbound: true, agentId: null }))} />
        </CanvasActionsProvider>
      </ReactFlowProvider>,
    );
    expect(screen.getByRole("button", { name: /bind a runner/i })).toBeInTheDocument();
  });

  it("says a working role is in flight with the live lamp and a word instead of a breathing ring", () => {
    renderNode(<RoleNode {...nodeProps("lane-agent-1::reviewer", roleData({ working: true }))} />);
    expect(screen.getByText(/in flight/i).closest("[data-status]")).toHaveAttribute("data-status", "live");
  });

  it("names the role node with every state it shows, and with the role alone when it shows none", () => {
    const { rerender } = renderNode(
      <RoleNode {...nodeProps("lane-agent-1::reviewer", roleData())} />,
    );
    expect(screen.getByRole("group", { name: /^role reviewer$/i })).toBeInTheDocument();

    rerender(
      <ReactFlowProvider>
        <CanvasActionsProvider actions={{}}>
          <RoleNode
            {...nodeProps(
              "lane-agent-1::reviewer",
              roleData({ working: true, hasStrand: true, missingFailureFallback: true, errorCount: 2 }),
            )}
          />
        </CanvasActionsProvider>
      </ReactFlowProvider>,
    );
    const node = screen.getByRole("group", { name: /^role reviewer/i });
    expect(node).toHaveAccessibleName(/in flight/i);
    expect(node).toHaveAccessibleName(/dead-end/i);
    expect(node).toHaveAccessibleName(/on_failure/i);
    expect(node).toHaveAccessibleName(/2 issues/i);
  });

  it("is a bordered card only while collapsed; expanded, it is a region its step cards sit in", () => {
    const { rerender } = renderNode(<RoleNode {...nodeProps("lane-agent-1::reviewer", roleData())} />);
    expect(screen.getByRole("group", { name: /^role reviewer$/i })).toHaveClass("border-border");

    rerender(
      <ReactFlowProvider>
        <CanvasActionsProvider actions={{}}>
          <RoleNode {...nodeProps("lane-agent-1::reviewer", roleData({ expanded: true }))} />
        </CanvasActionsProvider>
      </ReactFlowProvider>,
    );
    const region = screen.getByRole("group", { name: /^role reviewer$/i });
    expect(region).toHaveClass("bg-surface-2");
    expect(region).not.toHaveClass("border-border");
  });

  it("sizes its controls so they stay 24px when the canvas opens at the legibility floor", () => {
    renderNode(<RoleNode {...nodeProps("unbound::reviewer", roleData({ unbound: true, agentId: null }))} />);
    for (const name of [/expand/i, /focus/i, /bind a runner/i]) {
      const size = Number(/(?:^|\s)size-\[(\d+)px\]/.exec(screen.getByRole("button", { name }).className)?.[1]);
      expect(size * LEGIBLE_ZOOM).toBeGreaterThanOrEqual(24);
    }
  });

  it("names every icon control after the role it acts on", () => {
    renderNode(<RoleNode {...nodeProps("unbound::reviewer", roleData({ unbound: true, agentId: null }))} />);
    expect(screen.getByRole("button", { name: /expand.*reviewer/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /focus.*reviewer/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /bind a runner.*reviewer/i })).toBeInTheDocument();
  });

  it("calls onBindRole with the role name from the bind affordance", () => {
    const onBindRole = vi.fn();
    renderNode(
      <RoleNode
        {...nodeProps("unbound::reviewer", roleData({ unbound: true, agentId: null }))}
      />,
      { onBindRole },
    );
    fireEvent.click(screen.getByRole("button", { name: /bind a runner/i }));
    expect(onBindRole).toHaveBeenCalledWith("reviewer");
  });
});

describe("LifecycleStepNode", () => {
  it("shows the step label and kind", () => {
    renderNode(<LifecycleStepNode {...nodeProps("lane-agent-1::reviewer//review", stepData())} />);
    expect(screen.getByText("review")).toBeInTheDocument();
    expect(screen.getByText("llm")).toBeInTheDocument();
  });

  it("shows the decision icon when producesDecision", () => {
    renderNode(
      <LifecycleStepNode
        {...nodeProps("lane-agent-1::reviewer//review", stepData({ producesDecision: true }))}
      />,
    );
    expect(screen.getByLabelText(/decision/i)).toBeInTheDocument();
  });

  it("shows the terminal icon when terminal", () => {
    renderNode(
      <LifecycleStepNode
        {...nodeProps("lane-agent-1::reviewer//ship", stepData({ label: "ship", terminal: true }))}
      />,
    );
    expect(screen.getByLabelText(/terminal/i)).toBeInTheDocument();
  });

  it("calls onSelectStep with the node id + roleNodeId on click", () => {
    const onSelectStep = vi.fn();
    renderNode(
      <LifecycleStepNode {...nodeProps("lane-agent-1::reviewer//review", stepData())} />,
      { onSelectStep },
    );
    fireEvent.click(screen.getByText("review"));
    expect(onSelectStep).toHaveBeenCalledWith(
      "lane-agent-1::reviewer//review",
      "lane-agent-1::reviewer",
    );
  });

  it("is a button, so the keyboard can open a step as the pointer does", async () => {
    const onSelectStep = vi.fn();
    const user = userEvent.setup();
    renderNode(
      <LifecycleStepNode {...nodeProps("lane-agent-1::reviewer//review", stepData())} />,
      { onSelectStep },
    );
    const step = screen.getByRole("button", { name: /review/ });
    step.focus();
    await user.keyboard("{Enter}");
    expect(onSelectStep).toHaveBeenCalledWith(
      "lane-agent-1::reviewer//review",
      "lane-agent-1::reviewer",
    );
  });

  it("gives the step name the whole first line, with the kind beneath it", () => {
    renderNode(
      <LifecycleStepNode
        {...nodeProps("lane-agent-1::reviewer//fail", stepData({ label: "implementer_fail_move_back", kind: "move_card" }))}
      />,
    );
    const name = screen.getByText("implementer_fail_move_back");
    const kind = screen.getByText("move_card");
    expect(name.parentElement).not.toContainElement(kind);
  });

  it("says a dead end with the failure lamp and a word", () => {
    renderNode(
      <LifecycleStepNode {...nodeProps("lane-agent-1::reviewer//wake", stepData({ label: "wake", strand: true }))} />,
    );
    expect(screen.getByText(/dead-end/i).closest("[data-status]")).toHaveAttribute("data-status", "failure");
  });

  it("tokenizes both connection handles so their border flips in dark mode", () => {
    const { container } = renderNode(
      <LifecycleStepNode {...nodeProps("lane-agent-1::reviewer//review", stepData())} />,
    );
    const handles = container.querySelectorAll(".react-flow__handle");
    expect(handles).toHaveLength(2);
    // Stock handle border is #fff (white ring in dark) — pin it to the card token.
    handles.forEach((h) => {
      expect(h).toHaveClass("!bg-border");
      expect(h).toHaveClass("!border-card");
    });
  });
});
