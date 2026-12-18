// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import type { StageConfig } from "@/features/agents/api/pipelineConfig";
import { deriveRoleCapabilities } from "@/features/agents/utils/role-capabilities";
import { RolePromptsPanel } from "@/features/agents/components/prompts/RolePromptsPanel";
import { RoleCapabilitiesCard } from "./RoleCapabilitiesCard";

type RolePanelTab = "overview" | "prompts";

interface RolePanelProps {
  slug: string;
  stage: StageConfig;
}

// The role detail surface the graph opens when a role node is drilled into.
// Folds the (formerly separate) Roles glossary + Prompts editor into one place
// scoped to a single role: a grounded capability summary derived from the role's
// real lifecycle, and its per-stage prompts. The lifecycle STEP graph renders
// alongside this (in PipelineGraphView); this panel is the "what + prompts" half.
export function RolePanel({ slug, stage }: RolePanelProps) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<RolePanelTab>("overview");
  const capabilities = deriveRoleCapabilities(stage);

  const tabs: { id: RolePanelTab; label: string }[] = [
    { id: "overview", label: t("rolePanel.tabOverview") },
    { id: "prompts", label: t("rolePanel.tabPrompts") },
  ];

  return (
    <div className="flex h-full w-full flex-col gap-[12px] overflow-hidden border-t border-rule-strong pt-[12px]">
      <span className="text-row font-semibold text-foreground">{stage.role}</span>
      <div className="inline-flex w-fit gap-[2px]">
        {tabs.map((tabItem) => (
          <button
            key={tabItem.id}
            type="button"
            onClick={() => setTab(tabItem.id)}
            aria-pressed={tab === tabItem.id}
            className={cn(
              "inline-flex h-[28px] items-center rounded-[var(--radius-cap)] px-[10px] text-[12.5px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-[44px]",
              tab === tabItem.id
                ? "bg-surface-1 font-bold text-foreground ring-1 ring-inset ring-control"
                : "font-medium text-ink-2 hover:bg-surface-1 hover:text-foreground",
            )}
          >
            {tabItem.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto pr-[4px]">
        {tab === "overview" ? (
          <RoleCapabilitiesCard capabilities={capabilities} />
        ) : (
          <RolePromptsPanel slug={slug} role={stage.role} />
        )}
      </div>
    </div>
  );
}
