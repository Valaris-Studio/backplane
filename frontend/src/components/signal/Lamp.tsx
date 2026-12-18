// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { PLANE_GLYPH_PATH, PLANE_GLYPH_VIEWBOX } from "./plane-glyph";

export type LampKind = "live" | "waiting" | "failure" | "overdue" | "review" | "idle" | "done";

// Only live, waiting and failure (overdue is a failure) take a state color; everything else stays ink.
export const LAMP_TONE: Record<LampKind, string> = {
  live: "text-live",
  waiting: "text-waiting",
  failure: "text-failure",
  overdue: "text-failure",
  review: "text-ink-2",
  idle: "text-muted-foreground",
  done: "text-ink-2",
};

// A 1.5-unit stroke centred on r=4.25 fills the 10-unit box edge to edge, like the comps' inset ring.
const ring = <circle cx="5" cy="5" r="4.25" fill="none" stroke="currentColor" strokeWidth="1.5" />;

interface LampShape {
  viewBox: string;
  size: string;
  shape: ReactNode;
}

const LAMP_SHAPES: Record<LampKind, LampShape> = {
  // The plane is drawn larger and pulled in by a negative margin so it occupies the same box as the others.
  live: {
    viewBox: PLANE_GLYPH_VIEWBOX,
    size: "size-[1.05em] -m-[0.15em]",
    shape: <path d={PLANE_GLYPH_PATH} />,
  },
  waiting: {
    viewBox: "0 0 10 10",
    size: "size-[0.75em]",
    shape: (
      <>
        {ring}
        <path d="M5 .75a4.25 4.25 0 0 0 0 8.5z" />
      </>
    ),
  },
  failure: {
    viewBox: "0 0 10 10",
    size: "size-[0.75em]",
    shape: <rect width="10" height="10" rx="1" />,
  },
  overdue: {
    viewBox: "0 0 11 10",
    size: "h-[0.75em] w-[0.825em]",
    shape: <polygon points="5.5,0 11,10 0,10" />,
  },
  review: {
    viewBox: "0 0 10 10",
    size: "size-[0.75em]",
    shape: (
      <>
        {ring}
        <circle cx="5" cy="5" r="2" />
      </>
    ),
  },
  idle: {
    viewBox: "0 0 10 10",
    size: "size-[0.75em]",
    shape: ring,
  },
  done: {
    viewBox: "0 0 12 10",
    size: "h-[0.75em] w-[0.9em]",
    shape: <polygon points="0,5.5 1.68,3.8 4.56,6.2 10.32,0 12,1.6 4.56,10" />,
  },
};

interface LampProps {
  kind: LampKind;
  className?: string;
}

export function Lamp({ kind, className }: LampProps) {
  const { viewBox, size, shape } = LAMP_SHAPES[kind];

  return (
    <svg
      data-lamp={kind}
      aria-hidden="true"
      focusable="false"
      viewBox={viewBox}
      fill="currentColor"
      className={cn("inline-block shrink-0", size, LAMP_TONE[kind], className)}
    >
      {shape}
    </svg>
  );
}
