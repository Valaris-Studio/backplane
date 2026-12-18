// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { Row, RowList, SectionHeading, StatusLabel } from "@/components/signal";
import { cn } from "@/lib/utils";
import { usePipelineConfig } from "../hooks/usePipelineConfig";

interface Composition {
  nameKey: string;
  descKey: string;
  roles: string[];
}

interface TeamCompositionsProps {
  currentRoles: string[];
}

function rolesMatch(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sorted = [...a].sort();
  const sortedB = [...b].sort();
  return sorted.every((role, i) => role === sortedB[i]);
}

export function TeamCompositions({ currentRoles }: TeamCompositionsProps) {
  const { t } = useTranslation();
  const { slug = "" } = useParams<{ slug: string }>();
  const { roles: pipelineRoles } = usePipelineConfig(slug);

  const compositions = useMemo<Composition[]>(() => {
    if (pipelineRoles.length === 0) return [];
    const result: Composition[] = [
      {
        nameKey: "teams.compositions.standard.name",
        descKey: "teams.compositions.standard.desc",
        roles: [...pipelineRoles],
      },
    ];
    if (pipelineRoles.length > 2) {
      result.push({
        nameKey: "teams.compositions.minimal.name",
        descKey: "teams.compositions.minimal.desc",
        roles: pipelineRoles.slice(0, 2),
      });
    }
    if (pipelineRoles.length > 1) {
      result.push({
        nameKey: "teams.compositions.reviewOnly.name",
        descKey: "teams.compositions.reviewOnly.desc",
        roles: [pipelineRoles[1]!],
      });
    }
    return result;
  }, [pipelineRoles]);

  if (compositions.length === 0) return null;

  return (
    <section aria-labelledby="team-compositions-title" className="grid">
      <SectionHeading id="team-compositions-title" title={t("teams.compositions.title")} />
      <RowList aria-labelledby="team-compositions-title">
        {compositions.map((comp) => {
          const isActive = rolesMatch(currentRoles, comp.roles);
          return (
            <Row
              key={comp.nameKey}
              className="grid-cols-1 gap-y-[2px] py-[10px] sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_auto] sm:items-baseline sm:gap-x-[18px]"
            >
              <span className={cn("text-row text-foreground", isActive ? "font-bold" : "font-semibold")}>
                {t(comp.nameKey)}
              </span>
              <span className="text-small text-ink-2">
                {t(comp.descKey)}{" "}
                <span className="text-foreground">
                  {comp.roles
                    .map((role) => t(`teams.roles.${role}`, { defaultValue: role }))
                    .join(", ")}
                </span>
              </span>
              <span className="text-small">
                {isActive && (
                  <StatusLabel kind="done">{t("teams.compositions.current")}</StatusLabel>
                )}
              </span>
            </Row>
          );
        })}
      </RowList>
    </section>
  );
}
