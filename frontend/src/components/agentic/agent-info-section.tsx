// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as React from "react";
import { Bot, ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

type AgentInfoSectionProps = {
  title?: string;
  icon?: React.ReactNode;
  defaultCollapsed?: boolean;
  children: React.ReactNode;
  className?: string;
};

type AgentInfoSubtabProps = {
  title?: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
};

// An agent-owned surface sits on fine rules like every other section; the
// labelled bot mark in its header, not a colour, says who owns it.
const AGENTIC_SURFACE = "border-y border-border";

const AGENTIC_HEADER = "flex items-center gap-[8px] text-body font-semibold text-foreground";

function AgentInfoIcon({
  icon,
  altText,
}: {
  icon?: React.ReactNode;
  altText: string;
}) {
  if (icon) {
    return (
      <span role="img" aria-label={altText} className="inline-flex size-[16px] items-center justify-center text-ink-2">
        {icon}
      </span>
    );
  }
  return <Bot role="img" aria-label={altText} className="size-[16px] text-ink-2" />;
}

export function AgentInfoSection({
  title,
  icon,
  defaultCollapsed = true,
  children,
  className,
}: AgentInfoSectionProps) {
  const { t } = useTranslation();
  const resolvedTitle = title ?? t("agentic.section.title");
  const iconAlt = t("agentic.section.icon_alt");
  const [collapsed, setCollapsed] = React.useState(defaultCollapsed);

  const regionId = React.useId();

  return (
    <section className={cn(AGENTIC_SURFACE, className)} data-slot="agent-info-section">
      <button
        type="button"
        aria-expanded={!collapsed}
        aria-controls={regionId}
        onClick={() => setCollapsed((c) => !c)}
        data-slot="agent-info-header"
        className={cn(
          AGENTIC_HEADER,
          "min-h-[44px] w-full py-[8px] text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        )}
      >
        <AgentInfoIcon icon={icon} altText={iconAlt} />
        <span className="flex-1">{resolvedTitle}</span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "size-[16px] text-ink-2 transition-transform duration-200 ease-out",
            collapsed ? "rotate-0" : "rotate-180",
          )}
        />
      </button>
      <div
        id={regionId}
        hidden={collapsed}
        data-slot="agent-info-content"
        className="pb-[12px]"
      >
        {children}
      </div>
    </section>
  );
}

export function AgentInfoSubtab({
  title,
  icon,
  children,
  className,
}: AgentInfoSubtabProps) {
  const { t } = useTranslation();
  const resolvedTitle = title ?? t("agentic.section.title");
  const iconAlt = t("agentic.section.icon_alt");

  return (
    <section className={cn(AGENTIC_SURFACE, className)} data-slot="agent-info-subtab">
      <div
        data-slot="agent-info-header"
        className={cn(AGENTIC_HEADER, "border-b border-border py-[8px]")}
      >
        <AgentInfoIcon icon={icon} altText={iconAlt} />
        <span>{resolvedTitle}</span>
      </div>
      <div data-slot="agent-info-content" className="py-[12px]">
        {children}
      </div>
    </section>
  );
}
