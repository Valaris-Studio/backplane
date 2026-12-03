// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, type CSSProperties } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface GuideFlowNode {
  icon: LucideIcon;
  label: string;
  // The step a person has to act on; drawn in the amber of the pending strip.
  needsPerson?: boolean;
}

// Every diagram loops from its last node back to its second: the first node is
// the one-off entry (the library, the binding), the rest repeat.
const LOOP_ENTRY_INDEX = 1;

type GridPlacement = CSSProperties & {
  "--stacked-area": string;
  "--row-area": string;
};

// grid-area is "row-start / column-start / row-end / column-end". Each piece
// carries its place in both layouts so one set of elements serves the stacked
// (narrow) and the row (wide) drawing.
function placement(stackedArea: string, rowArea: string): GridPlacement {
  return { "--stacked-area": stackedArea, "--row-area": rowArea };
}

const PLACED =
  "[grid-area:var(--stacked-area)] @2xl:[grid-area:var(--row-area)]";

function ForwardArrow() {
  return (
    <svg
      viewBox="0 0 28 12"
      className="h-3 w-7 rotate-90 text-primary/70 @2xl:rotate-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2 6h23M20.5 1.5 25.5 6l-4.5 4.5" />
    </svg>
  );
}

function ReturnArrowHead({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 10 10"
      className={cn("absolute h-2.5 w-2.5 text-primary", className)}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M1.5 3 5 7.5 8.5 3" />
    </svg>
  );
}

export function GuideFlowDiagram({
  name,
  description,
  nodes,
  returnLabel,
  lastNodeNote,
}: {
  name: string;
  description: string;
  nodes: GuideFlowNode[];
  returnLabel: string;
  lastNodeNote?: string;
}) {
  const descriptionId = useId();
  const lastIndex = nodes.length - 1;

  // Row layout: each node spans two half-columns so the return path can start
  // and end exactly on node centres; a narrow column between nodes holds the
  // arrow. Stacked layout: a gutter column for the return path, then the nodes.
  const rowColumns = `${"minmax(0,1fr) minmax(0,1fr) 1.75rem ".repeat(lastIndex)}minmax(0,1fr) minmax(0,1fr)`;
  const rowColumnOf = (index: number) => 3 * index + 1;
  const stackedRowOf = (index: number) => 2 * index + 1;

  return (
    <div className="rounded-[var(--radius-md)] border border-border/60 bg-[color:var(--color-surface-1)] px-3 py-3 @2xl:px-4">
      <div
        role="img"
        aria-label={name}
        aria-describedby={descriptionId}
        style={{ "--row-columns": rowColumns } as CSSProperties}
        className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-y-1 @2xl:[grid-template-columns:var(--row-columns)] @2xl:gap-y-1.5"
      >
        <div
          style={placement(
            `${stackedRowOf(LOOP_ENTRY_INDEX)} / 1 / ${stackedRowOf(lastIndex) + 1} / 2`,
            `1 / ${rowColumnOf(LOOP_ENTRY_INDEX) + 1} / 2 / ${rowColumnOf(lastIndex) + 1}`,
          )}
          className={cn(PLACED, "flex items-stretch @2xl:flex-col")}
        >
          <span className="rotate-180 self-center whitespace-nowrap text-[0.68rem] font-medium leading-none text-primary [writing-mode:vertical-rl] @2xl:rotate-0 @2xl:pb-1 @2xl:[writing-mode:horizontal-tb]">
            {returnLabel}
          </span>
          {/* my-5 is half a stacked node's minimum height, so the bracket
              meets the first and last looping node at their centres. */}
          <span className="relative my-5 ml-1 flex-1 rounded-l-[var(--radius-md)] border-b border-l border-t border-dashed border-primary/60 @2xl:my-0 @2xl:ml-0 @2xl:h-3.5 @2xl:flex-none @2xl:rounded-l-none @2xl:rounded-t-[var(--radius-md)] @2xl:border-b-0 @2xl:border-r">
            <ReturnArrowHead className="-right-0.5 -top-[5.5px] -rotate-90 @2xl:-bottom-0.5 @2xl:-left-[5.5px] @2xl:right-auto @2xl:top-auto @2xl:rotate-0" />
          </span>
        </div>

        {nodes.map((node, index) => {
          const Icon = node.icon;
          return (
            <div
              key={node.label}
              style={placement(
                `${stackedRowOf(index)} / 2 / ${stackedRowOf(index) + 1} / 3`,
                `2 / ${rowColumnOf(index)} / 3 / ${rowColumnOf(index) + 2}`,
              )}
              className={cn(
                PLACED,
                "flex min-h-10 items-center gap-2.5 rounded-[var(--radius-md)] border px-3 py-1.5 text-left @2xl:flex-col @2xl:justify-start @2xl:gap-2 @2xl:px-2 @2xl:py-3 @2xl:text-center",
                node.needsPerson
                  ? "border-amber-500/70 bg-amber-50 dark:border-amber-600/70 dark:bg-amber-950/25"
                  : "border-border/70 bg-card",
              )}
            >
              <span
                className={cn(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                  node.needsPerson
                    ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
                    : "bg-primary/10 text-primary",
                )}
              >
                <Icon className="h-3.5 w-3.5" />
              </span>
              <span className="text-[0.8rem] font-medium leading-snug text-foreground">
                {node.label}
              </span>
            </div>
          );
        })}

        {nodes.slice(0, lastIndex).map((node, index) => (
          <div
            key={node.label}
            style={placement(
              `${stackedRowOf(index) + 1} / 2 / ${stackedRowOf(index) + 2} / 3`,
              `2 / ${rowColumnOf(index) + 2} / 3 / ${rowColumnOf(index) + 3}`,
            )}
            className={cn(PLACED, "flex h-5 items-center justify-center @2xl:h-auto")}
          >
            <ForwardArrow />
          </div>
        ))}

        {lastNodeNote ? (
          <p
            style={placement(
              `${stackedRowOf(lastIndex) + 1} / 2 / ${stackedRowOf(lastIndex) + 2} / 3`,
              `3 / ${rowColumnOf(lastIndex)} / 4 / ${rowColumnOf(lastIndex) + 2}`,
            )}
            className={cn(
              PLACED,
              "px-3 text-[0.7rem] leading-snug text-muted-foreground @2xl:px-0 @2xl:text-center",
            )}
          >
            {lastNodeNote}
          </p>
        ) : null}
      </div>
      <p id={descriptionId} className="sr-only">
        {description}
      </p>
    </div>
  );
}
