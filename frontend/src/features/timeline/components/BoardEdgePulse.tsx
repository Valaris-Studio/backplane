// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { motion } from "motion/react";
import type { StepDescriptor } from "../utils/event-descriptor";

// Presentational off-board cue: a thin accent line along the board's top edge
// for events that DON'T structurally change a board card (notes, dependencies,
// board edits, generic activity), so the eye registers "something happened
// off-board" without a card animating. Column edits render NOTHING (lanes are
// board chrome, not off-board). With motion the line brightens once per event
// (keyed on its id); under reduced motion it stays still.

interface Props {
  eventId: string;
  descriptor: StepDescriptor;
  reducedMotion: boolean;
}

export function BoardEdgePulse({ eventId, descriptor, reducedMotion }: Props) {
  if (descriptor.touchesBoard || descriptor.kind === "column") return null;

  const accent = `var(${descriptor.accentToken})`;

  // The base track is a thin accent line; in motion mode the full accent lights
  // it once and settles, re-triggered per event id.
  return (
    <div
      data-testid="board-edge-pulse"
      data-static={reducedMotion ? "true" : "false"}
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-0 z-10 h-[2px] overflow-hidden"
      style={{
        background: `color-mix(in oklab, ${accent} 45%, transparent)`,
      }}
    >
      {reducedMotion ? null : (
        <motion.div
          key={eventId}
          className="absolute inset-0"
          style={{ background: accent }}
          initial={{ opacity: 0 }}
          animate={{ opacity: [0, 1, 0] }}
          transition={{ duration: 1.1, ease: "easeOut" }}
        />
      )}
    </div>
  );
}
