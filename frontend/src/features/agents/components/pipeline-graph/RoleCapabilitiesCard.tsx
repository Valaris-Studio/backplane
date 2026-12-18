// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import {
  ArrowRightLeft,
  Code2,
  FileText,
  GitMerge,
  GitPullRequest,
  Inbox,
  ListChecks,
  ScrollText,
  ShieldCheck,
  Tag,
} from "lucide-react";
import type { RoleCapabilities } from "@/features/agents/utils/role-capabilities";

interface RoleCapabilitiesCardProps {
  capabilities: RoleCapabilities;
}

const FACT_LABEL_TYPE = "flex items-center gap-[6px] text-fine font-semibold text-ink-2";

// A grounded "what this role does" summary, derived from the role's actual
// lifecycle (see deriveRoleCapabilities) — replaces the old hardcoded glossary
// that drifted from the backend default config. Shows only the capabilities the
// role genuinely has, plus its inbox column and where it hands cards off.
export function RoleCapabilitiesCard({ capabilities: cap }: RoleCapabilitiesCardProps) {
  const { t } = useTranslation();

  const caps: { key: string; icon: typeof Code2; active: boolean }[] = [
    { key: "writesCode", icon: Code2, active: cap.writesCode },
    { key: "producesDecision", icon: ListChecks, active: cap.producesDecision },
    { key: "writesNotes", icon: ScrollText, active: cap.writesNotes },
    { key: "mutatesBacklog", icon: FileText, active: cap.mutatesBacklog },
    { key: "opensPR", icon: GitPullRequest, active: cap.opensPR },
    { key: "reviewsPR", icon: ShieldCheck, active: cap.reviewsPR },
    { key: "mergesPR", icon: GitMerge, active: cap.mergesPR },
    { key: "appliesLabels", icon: Tag, active: cap.appliesLabels },
  ];
  const activeCaps = caps.filter((c) => c.active);

  return (
    <div className="flex flex-col gap-[14px]">
      <div className="flex flex-col gap-[6px]">
        <p className={FACT_LABEL_TYPE}>{t("rolePanel.capabilitiesLabel")}</p>
        {activeCaps.length === 0 ? (
          <p className="text-small text-ink-2">{t("rolePanel.noCapabilities")}</p>
        ) : (
          <ul role="list" className="flex flex-wrap gap-x-[14px] gap-y-[6px]">
            {activeCaps.map(({ key, icon: Icon }) => (
              <li key={key} className="inline-flex items-center gap-[6px] text-small text-foreground">
                <Icon className="size-[14px] text-ink-2" aria-hidden />
                {t(`rolePanel.caps.${key}`)}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="grid grid-cols-1 gap-[12px] border-t border-border pt-[12px] sm:grid-cols-2">
        <FlowFact
          icon={Inbox}
          label={t("rolePanel.inboxLabel")}
          values={cap.discoverColumnType ? [cap.discoverColumnType] : []}
          emptyText={t("rolePanel.inboxNone")}
        />
        <FlowFact
          icon={ArrowRightLeft}
          label={t("rolePanel.handsOffLabel")}
          values={[
            ...cap.movesCardsTo.map((c) => t("rolePanel.toColumn", { column: c })),
            ...cap.wakesRoles.map((r) => t("rolePanel.wakesRole", { role: r })),
          ]}
          emptyText={t("rolePanel.handsOffNone")}
        />
      </div>

      <div className="flex flex-wrap items-center gap-x-[14px] gap-y-[4px] border-t border-border pt-[12px] text-small text-ink-2">
        <span>{t("rolePanel.stepCount", { count: cap.stepCount })}</span>
        {cap.usesApproval ? (
          <span className="inline-flex items-center gap-[6px] text-foreground">
            <ShieldCheck className="size-[14px] text-ink-2" aria-hidden />
            {t("rolePanel.usesApproval")}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function FlowFact({
  icon: Icon,
  label,
  values,
  emptyText,
}: {
  icon: typeof Inbox;
  label: string;
  values: string[];
  emptyText: string;
}) {
  return (
    <div className="flex flex-col gap-[6px]">
      <p className={FACT_LABEL_TYPE}>
        <Icon className="size-[14px]" aria-hidden />
        {label}
      </p>
      {values.length === 0 ? (
        <p className="text-small text-ink-2">{emptyText}</p>
      ) : (
        <ul role="list" className="flex flex-wrap gap-[4px]">
          {values.map((v) => (
            <li key={v}>
              <code className="rounded-[var(--radius-cap)] border border-border px-[5px] font-mono text-fine text-foreground">
                {v}
              </code>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
