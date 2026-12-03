// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Fragment } from "react";

// Guide copy marks tool names, prompt names and paths with backticks. Trans
// tags are not an option: the copy also carries literal angle tokens such as
// <slug>, which Trans would read as elements.
const BACKTICKED_SPAN = /`([^`]+)`/;

export function GuideText({ text }: { text: string }) {
  // split() with one capture group alternates prose (even) and code (odd).
  const segments = text.split(BACKTICKED_SPAN);
  return (
    <>
      {segments.map((segment, index) =>
        index % 2 === 1 ? (
          <code
            key={index}
            className="rounded-[var(--radius-cap)] bg-[color:var(--color-muted)] px-1 py-0.5 font-mono text-[0.85em] text-foreground"
          >
            {segment}
          </code>
        ) : (
          <Fragment key={index}>{segment}</Fragment>
        ),
      )}
    </>
  );
}
