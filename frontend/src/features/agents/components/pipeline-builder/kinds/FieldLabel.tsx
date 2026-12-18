// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { RichTooltip } from "@/components/ui/rich-tooltip";
import { HelpIcon, plainText } from "../HelpIcon";

// Shared label for kind-editor param fields. Mirrors LlmEditor's local
// LabelWithTooltip: a `<label>` (or visual `<span>` for widgets that can't
// take an htmlFor association) with an optional info-icon RichTooltip pulling
// content from `ui.tooltips.<tooltipKey>`. Keeps the 18 editors from each
// re-implementing the same accessible trigger.
export function FieldLabel({
  htmlFor,
  id,
  children,
  tooltipKey,
  as = "label",
}: {
  htmlFor?: string;
  // Lets a button-based Select name itself "label + current value" through
  // aria-labelledby. Such a label must omit htmlFor: a native <label for> would
  // replace the trigger's own content in that self-reference.
  id?: string;
  children: React.ReactNode;
  tooltipKey?: string;
  as?: "label" | "span";
}) {
  const className =
    "mb-[6px] flex items-center gap-[6px] text-fine font-semibold text-ink-2";
  // The help sits beside the label element, never inside it: its words would
  // otherwise join the field's accessible name.
  const help = tooltipKey ? (
    <RichTooltip i18nKey={tooltipKey} side="top">
      <HelpIcon topic={plainText(children).trim() || undefined} />
    </RichTooltip>
  ) : null;
  if (as === "span") {
    return (
      <span className={className}>
        <span id={id}>{children}</span>
        {help}
      </span>
    );
  }
  return (
    <span className={className}>
      <label id={id} htmlFor={htmlFor}>
        {children}
      </label>
      {help}
    </span>
  );
}
