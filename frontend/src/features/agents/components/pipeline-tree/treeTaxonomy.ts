// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// The single source of truth for pipeline-tree node colour. Pills consume it
// today; the north-star diagram view (definition: roles as nodes, edges at a
// glance) is meant to consume the SAME mapping so a tree node and a diagram
// node never disagree about what colour a `discover` step is.
//
// These are categories, so they never borrow a state hue (live, waiting,
// failure, nor the primary green): structural nodes are ink, step families
// take the categorical `series-*` palette, which holds 3:1 on both canvases in
// both themes. The className paints the small mark beside a node's label.

import type { LifecycleKindName } from "../../api/pipelineConfig";

export const TREE_NODE_KINDS = [
  "config",
  "scheduling",
  "role",
  "step",
  "propertyGroup",
] as const;

export type TreeNodeKind = (typeof TREE_NODE_KINDS)[number];

export interface TreeAccent {
  /** Tailwind utilities carrying the token-backed category mark. */
  className: string;
  /** i18n key for the node kind's human label (legend, aria descriptions). */
  labelKey: string;
}

const NODE_ACCENTS: Record<TreeNodeKind, TreeAccent> = {
  config: {
    className: "bg-foreground",
    labelKey: "pipelineTree.nodeKind.config",
  },
  scheduling: {
    className: "bg-ink-2",
    labelKey: "pipelineTree.nodeKind.scheduling",
  },
  role: {
    className: "bg-ink-2",
    labelKey: "pipelineTree.nodeKind.role",
  },
  step: {
    className: "bg-muted-foreground",
    labelKey: "pipelineTree.nodeKind.step",
  },
  propertyGroup: {
    className: "bg-muted-foreground",
    labelKey: "pipelineTree.nodeKind.propertyGroup",
  },
};

const ACQUIRE: TreeAccent = { className: "bg-series-1", labelKey: "pipelineTree.stepFamily.acquire" };
const REASON: TreeAccent = { className: "bg-series-2", labelKey: "pipelineTree.stepFamily.reason" };
const BOARD: TreeAccent = { className: "bg-series-3", labelKey: "pipelineTree.stepFamily.board" };
const GIT: TreeAccent = { className: "bg-series-5", labelKey: "pipelineTree.stepFamily.git" };
const CONTROL: TreeAccent = { className: "bg-series-4", labelKey: "pipelineTree.stepFamily.control" };
const TERMINAL: TreeAccent = { className: "bg-series-6", labelKey: "pipelineTree.stepFamily.terminal" };

// Step accenting groups the 20 lifecycle kinds by what they DO, so the tree
// reads as families rather than 20 unrelated colours: acquisition (discover,
// claim), reasoning (llm, sensor), board mutation, git/PR, and control flow.
// Anything unmapped falls back to the neutral `step` accent — a new backend
// kind renders plainly instead of crashing, and the drift test names it.
const STEP_ACCENTS: Record<LifecycleKindName, TreeAccent> = {
  discover: ACQUIRE,
  claim: ACQUIRE,
  llm: REASON,
  sensor: REASON,
  mcp_call: REASON,
  move_card: BOARD,
  apply_label: BOARD,
  remove_label: BOARD,
  create_note: BOARD,
  create_fix_cards: BOARD,
  git_setup: GIT,
  skills_setup: GIT,
  create_pr: GIT,
  enable_auto_merge: GIT,
  merge_pr: GIT,
  post_pr_review: GIT,
  enqueue_for_merge: GIT,
  branch: CONTROL,
  wake_role: CONTROL,
  ship: CONTROL,
  end: TERMINAL,
};

export function treeNodeAccentFor(kind: TreeNodeKind): TreeAccent {
  return NODE_ACCENTS[kind];
}

export function stepAccentFor(kind: LifecycleKindName): TreeAccent {
  return STEP_ACCENTS[kind] ?? NODE_ACCENTS.step;
}
