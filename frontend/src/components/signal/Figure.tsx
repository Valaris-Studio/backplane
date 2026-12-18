// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

export type FigureFace = "data" | "ui";

interface FigureProps {
  children: ReactNode;
  className?: string;
  face?: FigureFace;
}

// B612 Mono gives the comma, the point and the space a full cell, so "0,71 US$" reads as two numbers.
// Decimals, currency and values with a space are set in the UI face with tabular numerals instead; integers,
// ids and machine values stay in the data face. The caller's size applies to both, so a mixed column still aligns.
const FACE_CLASSES: Record<FigureFace, string> = {
  data: "font-data tabular-nums tracking-[-0.01em]",
  ui: "font-sans tabular-nums",
};

// One decimal separator between digits, not preceded by a letter or another separator:
// "0,71", "3.5" and "45,0s" match; "v0.1.4" and "10.0.0.1" do not.
const DECIMAL_NUMBER = /(?<![\p{L}\d.,])[-−+]?\d+[.,]\d+(?![\d.,])/u;
const CURRENCY_SIGN = /\p{Sc}/u;
// A space inside a value, after a number or a unit: "67 B", "12 ms", "12m 47s". B612 Mono gives it a full cell.
const SPACE_IN_VALUE = /\d\s+\p{L}|\d\p{L}+\s+\d/u;
// \s covers the no-break and narrow no-break spaces locales put before units and "%".
const SPACE_BEFORE_PERCENT = /\s+%/gu;

function faceForText(text: string): FigureFace {
  return DECIMAL_NUMBER.test(text) || CURRENCY_SIGN.test(text) || SPACE_IN_VALUE.test(text) ? "ui" : "data";
}

function figureText(children: ReactNode): string | null {
  if (typeof children === "number") {
    return Number.isInteger(children) ? String(children) : formatNumber(children, { useGrouping: false });
  }
  if (typeof children === "string") return children.replace(SPACE_BEFORE_PERCENT, "%");
  return null;
}

// Pass raw numbers, never grouped strings: figures carry no thousands separators.
export function Figure({ children, className, face }: FigureProps) {
  const text = figureText(children);
  const chosenFace = face ?? (text === null ? "data" : faceForText(text));

  return (
    <span data-figure-face={chosenFace} className={cn(FACE_CLASSES[chosenFace], className)}>
      {text ?? children}
    </span>
  );
}
