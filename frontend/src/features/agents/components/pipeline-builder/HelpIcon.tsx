// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { isValidElement, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Info } from "lucide-react";
import { cn } from "@/lib/utils";

// The words a label shows, read from its markup, so a help button beside a
// label written as JSX still says "Help: <those words>".
export function plainText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(plainText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return plainText(node.props.children);
  return "";
}

// The content of an icon-only RichTooltip trigger. The trigger around plain
// content is a focusable span with no role (ruling 29.2), so an icon alone
// would be a silent stop: the sr-only words say what the help is about. Never
// place it inside a <label>: its words would join the field's name.
export function HelpIcon({
  topic,
  className,
  testId,
}: {
  topic?: string;
  className?: string;
  testId?: string;
}) {
  const { t } = useTranslation();
  return (
    <>
      <Info data-testid={testId} className={cn("size-[13px] text-muted-foreground", className)} aria-hidden />
      <span className="sr-only">
        {topic ? t("pipelineBuilder.helpFor", { topic }) : t("pipelineBuilder.help")}
      </span>
    </>
  );
}
