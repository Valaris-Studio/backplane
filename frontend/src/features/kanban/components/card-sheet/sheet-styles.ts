// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// Sizes here are px on purpose: the spacing scale is 0.22rem on a 14px root, so `size-11` is
// about 34px, not the 44px a touch target needs.

// A standalone link or link-like button in the sheet: ink, with a 1px underline at the control
// boundary so it reads as actionable without colour.
export const sheetLink =
  "rounded-[2px] text-foreground underline decoration-control decoration-1 underline-offset-4 transition-[text-decoration-color] duration-150 ease-out hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline";

// 32px on a pointer, 44px under 640px where the sheet is a touch screen.
export const sheetIconButton =
  "inline-grid size-[44px] shrink-0 place-items-center rounded-[var(--radius-cap)] text-ink-2 transition-colors duration-150 ease-out hover:bg-surface-1 hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-45 sm:size-[32px]";

// Group headings inside a tab (Description, People, Blockers...): a label, not a title, so the
// UI face, overriding the display face the base styles give every heading element.
export const sheetGroupHeading = "font-sans text-fine font-bold text-ink-2";

// A group of facts in the card tab's margin. When the tab is too narrow for a margin column
// (a phone, or a narrow sheet) each group becomes a row: its label on the left, its facts on the right.
export const sheetMarginGroup = "@max-[40rem]:grid @max-[40rem]:grid-cols-[104px_minmax(0,1fr)] @max-[40rem]:gap-x-[12px]";
export const sheetMarginLabel = "mb-[6px] @max-[40rem]:mb-0 @max-[40rem]:self-start @max-[40rem]:pt-[3px]";

// Section titles inside the Related and Execution tabs, in the voice of the product.
export const sheetSectionTitle = "font-display text-section font-semibold tracking-[-0.005em] text-foreground";

// Sections of a tab are separated by fine rules, never boxed. A section that renders nothing
// (sessions without a paired device) keeps its empty node, which must not draw a rule.
export const sheetSections = "grid content-start [&>*+*:not(:empty)]:mt-[20px] [&>*+*:not(:empty)]:border-t [&>*+*:not(:empty)]:border-border [&>*+*:not(:empty)]:pt-[18px]";
