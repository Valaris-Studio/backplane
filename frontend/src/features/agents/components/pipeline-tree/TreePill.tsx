// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { LifecycleKindName } from "../../api/pipelineConfig";
import { treeDisclosureId } from "./TreeDisclosure";
import { stepAccentFor, treeNodeAccentFor, type TreeNodeKind } from "./treeTaxonomy";

export interface TreePillProps {
  /** Taxonomy bucket — drives the accent and, later, the diagram node shape. */
  nodeKind: TreeNodeKind;
  /**
   * Role and step nodes pass their draft `_dndId`; synthetic nodes pass an id
   * from usePipelineTreeState. Also derives the `aria-controls` target.
   */
  nodeId: string;
  label: string;
  /** Lifecycle kind of a `step` node — accents by kind family rather than generically. */
  stepKind?: LifecycleKindName;
  /** Terse right-of-label context, e.g. "4 steps" or a target column. */
  summary?: ReactNode;
  /** Count or error chip; callers pass a Badge. */
  badge?: ReactNode;
  /**
   * Cumulative validation errors at or below this node. Mirrored onto
   * `data-error-count` so "a collapsed ancestor still advertises the problem"
   * is assertable without depending on how the badge happens to render.
   */
  errorCount?: number;
  icon?: ReactNode;
  expanded?: boolean;
  /** Absent ⇒ leaf node: no chevron, no aria-expanded, still focusable. */
  onToggle?: () => void;
  className?: string;
  /**
   * Roving tabindex: exactly one pill in the tree is tabbable at a time, so Tab
   * enters the tree in one stop (then reaches only that node's own controls)
   * and arrows move within it.
   * Absent ⇒ the pill is not part of a roving group and stays natively tabbable.
   */
  tabbable?: boolean;
  onFocus?: () => void;
  onKeyDown?: (event: ReactKeyboardEvent<HTMLButtonElement>) => void;
}

// Roles and steps are the objects a person named, so their names lead their
// rows a step larger; the structural nodes read at body size.
const NAMED_KINDS: ReadonlySet<TreeNodeKind> = new Set(["role", "step"]);

export function TreePill({
  nodeKind,
  nodeId,
  label,
  stepKind,
  summary,
  badge,
  errorCount,
  icon,
  expanded,
  onToggle,
  className,
  tabbable,
  onFocus,
  onKeyDown,
}: TreePillProps) {
  const accent =
    nodeKind === "step" && stepKind
      ? stepAccentFor(stepKind)
      : treeNodeAccentFor(nodeKind);

  const isToggleable = typeof onToggle === "function";
  const inRovingGroup = tabbable !== undefined;

  return (
    <button
      type="button"
      // A native <button> gives Enter AND Space activation for free; handling
      // keydown manually here would double-fire on Enter.
      onClick={onToggle}
      onFocus={onFocus}
      onKeyDown={onKeyDown}
      // `treeitem` only INSIDE a role="tree" container — which is exactly when
      // the pill joins the roving group. A pill rendered standalone stays a
      // plain button, because a lone treeitem is invalid ARIA, not a nicety.
      role={inRovingGroup ? "treeitem" : undefined}
      tabIndex={inRovingGroup ? (tabbable ? 0 : -1) : undefined}
      aria-expanded={isToggleable ? expanded === true : undefined}
      aria-controls={
        isToggleable && expanded ? treeDisclosureId(nodeId) : undefined
      }
      data-node-id={nodeId}
      data-node-kind={nodeKind}
      data-error-count={
        errorCount !== undefined && errorCount > 0 ? errorCount : undefined
      }
      className={cn(
        "inline-flex min-h-[36px] max-w-full items-center gap-[8px] rounded-[var(--radius-cap)] px-[6px] text-left text-foreground",
        "transition-colors duration-150 ease-out hover:bg-surface-1",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        "pointer-coarse:min-h-[44px]",
        className,
      )}
    >
      {isToggleable ? (
        <ChevronRight
          aria-hidden
          className={cn(
            "size-[14px] shrink-0 text-ink-2 motion-safe:transition-transform motion-safe:duration-150",
            expanded && "rotate-90",
          )}
        />
      ) : (
        <span aria-hidden className="size-[14px] shrink-0" />
      )}
      <span aria-hidden data-accent className={cn("size-[8px] shrink-0 rounded-full", accent.className)} />
      {icon ? <span className="shrink-0">{icon}</span> : null}
      <span className={cn("min-w-0 truncate font-semibold", NAMED_KINDS.has(nodeKind) ? "text-row" : "text-body")}>
        {label}
      </span>
      {/* A zero basis lets the summary take only the space the name leaves, so
          on a narrow row it is cut first and the name stays whole. */}
      {summary ? (
        <span className="min-w-0 flex-1 basis-0 truncate text-small text-ink-2">{summary}</span>
      ) : null}
      {badge ? <span className="ml-auto shrink-0 pl-[4px]">{badge}</span> : null}
    </button>
  );
}
