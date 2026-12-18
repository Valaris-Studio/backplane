// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Plus, Trash2, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/layout/EmptyState";
import { Row, RowList, SectionHeading } from "@/components/signal";
import { useTeams, useDeactivateTeam, useRemoveTeamMember } from "../hooks/useTeams";
import { CreateTeamDialog } from "./CreateTeamDialog";
import { AddTeamMemberDialog } from "./AddTeamMemberDialog";
import type { TeamRead } from "../api/teams";

interface TeamPanelProps {
  slug: string;
  /** Where the panel is the page's own section, its heading; a host that already titles it omits this. */
  title?: string;
}

const ROW_LINK =
  "rounded-sm text-row font-semibold text-foreground hover:underline hover:decoration-control hover:underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

const ICON_ACTION = "size-[30px] text-ink-2 hover:text-foreground";

export function TeamPanel({ slug, title }: TeamPanelProps) {
  const { t } = useTranslation();
  const { data: teams, isLoading, isError } = useTeams(slug);
  const [createOpen, setCreateOpen] = useState(false);

  // One primary per screen: on its own tab Create team is the primary; hosted in
  // the Runners tab, beside Create runner, it is the quiet sibling.
  const createButton = (
    <Button size="sm" variant={title ? "default" : "outline"} onClick={() => setCreateOpen(true)}>
      <Plus aria-hidden="true" />
      {t("teams.create")}
    </Button>
  );

  // With no teams, the empty state carries the one Create team; it does not also float above.
  const isEmpty = !isLoading && !isError && teams?.length === 0;
  const headingAction = isEmpty ? undefined : createButton;

  return (
    <div className="grid gap-[12px]">
      {title ? (
        <SectionHeading title={title} count={teams?.length} actions={headingAction} />
      ) : headingAction ? (
        <div className="flex justify-end">{headingAction}</div>
      ) : null}

      {isLoading ? (
        <SkeletonRegion>
          {[0, 1].map((index) => (
            <div key={index} className="flex min-h-[56px] items-center gap-[18px] border-b border-border">
              <Skeleton className="h-[16px] w-[30%]" />
              <Skeleton className="ml-auto h-[14px] w-[15%]" />
            </div>
          ))}
        </SkeletonRegion>
      ) : isError ? (
        <div role="alert">
          <EmptyState
            className="py-[16px]"
            title={t("teams.listLoadErrorTitle")}
            description={t("common.loadError")}
          />
        </div>
      ) : !teams?.length ? (
        <EmptyState
          className="py-[16px]"
          title={t("teams.empty")}
          description={t("teams.emptyDescription")}
          action={createButton}
        />
      ) : (
        // A titled panel's heading already draws the rule above the first row.
        <RowList aria-label={t("teams.title")} className={title ? undefined : "border-t border-border"}>
          {teams.map((team) => (
            <TeamRow key={team.id} team={team} slug={slug} />
          ))}
        </RowList>
      )}

      <CreateTeamDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        slug={slug}
      />
    </div>
  );
}

function TeamRow({ team, slug }: { team: TeamRead; slug: string }) {
  const { t } = useTranslation();
  // A known role reads in words; a custom role is configuration and reads as configured.
  const roleLabel = (role: string) => t(`teams.roles.${role}`, { defaultValue: role });
  const [addOpen, setAddOpen] = useState(false);
  const deactivate = useDeactivateTeam(slug);
  const removeMember = useRemoveTeamMember(slug);
  const nameId = useId();

  return (
    <Row aria-labelledby={nameId} className="grid-cols-1 py-[10px]">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-[18px]">
        <div className="grid min-w-0 gap-y-[2px]">
          <div className="flex flex-wrap items-baseline gap-x-[12px] gap-y-[2px]">
            <Link id={nameId} to={`/${slug}/teams/${team.id}`} className={ROW_LINK}>
              {team.name}
            </Link>
            <span className="text-small text-ink-2">
              {t("teams.memberCount", { count: team.members.length })}
            </span>
          </div>
          {team.description && (
            <p className="line-clamp-2 text-small text-ink-2">{team.description}</p>
          )}
        </div>
        <div className="flex items-center gap-[2px]">
          <Button
            size="icon"
            variant="ghost"
            className={ICON_ACTION}
            onClick={() => setAddOpen(true)}
            title={t("teams.addMember")}
            aria-label={t("a11y.agents.addMemberNamed", { team: team.name })}
          >
            <UserPlus aria-hidden="true" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className={ICON_ACTION}
            onClick={() => deactivate.mutate(team.id)}
            title={t("teams.deactivate")}
            aria-label={t("a11y.agents.deactivateTeamNamed", { team: team.name })}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      </div>

      {team.members.length > 0 && (
        <ul role="list" className="mt-[6px] grid gap-y-[2px] pl-[14px]">
          {team.members.map((member) => (
            <li
              key={member.agent_id}
              className="flex min-h-[32px] flex-wrap items-center gap-x-[10px] text-small"
            >
              <span className="font-semibold text-foreground">{member.agent_name}</span>
              <RichTooltip i18nKey="runners.team.roleAssignment" side="top">
                <span className="text-ink-2">
                  {member.roles.map(roleLabel).join(", ")}
                </span>
              </RichTooltip>
              <button
                type="button"
                className="inline-grid size-[28px] place-items-center rounded-sm text-ink-2 hover:bg-surface-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring pointer-coarse:size-[44px]"
                onClick={() =>
                  removeMember.mutate({ teamId: team.id, agentId: member.agent_id })
                }
                title={t("teams.removeMember")}
                aria-label={t("a11y.agents.removeMemberNamed", { member: member.agent_name })}
              >
                <X aria-hidden="true" className="size-[14px]" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <AddTeamMemberDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        slug={slug}
        teamId={team.id}
        existingMembers={team.members}
      />
    </Row>
  );
}
