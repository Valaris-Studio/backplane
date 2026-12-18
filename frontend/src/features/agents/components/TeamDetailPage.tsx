// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Trash2, UserPlus, X } from "lucide-react";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { ExportButton } from "@/components/export/export-button";
import { InfoTooltip } from "@/components/shared/InfoTooltip";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/layout/EmptyState";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  Figure,
  Lamp,
  Row,
  RowList,
  SectionHeading,
  StatusLabel,
} from "@/components/signal";
import { AddTeamMemberDialog } from "./AddTeamMemberDialog";
import { PipelineDiagram } from "./PipelineDiagram";
import { TeamCompositions } from "./TeamCompositions";
import { useTeam, useDeactivateTeam, useRemoveTeamMember } from "../hooks/useTeams";
import { usePipelineConfig } from "../hooks/usePipelineConfig";
import { useBoards } from "@/features/kanban/api/use-boards";

const BACK_LINK =
  "inline-flex min-h-[44px] items-center gap-1.5 rounded-sm text-body font-semibold text-ink-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

const TEXT_LINK =
  "rounded-sm font-semibold text-foreground underline decoration-control decoration-1 underline-offset-4 hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

function BackToRunners({ slug }: { slug: string }) {
  const { t } = useTranslation();
  return (
    <Link to={`/${slug}/runner/runners`} className={BACK_LINK}>
      <ArrowLeft className="size-[16px]" aria-hidden="true" />
      {t("runnerTabs.runners")}
    </Link>
  );
}

export function TeamDetailPage() {
  const { slug = "", teamId = "" } = useParams();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [addOpen, setAddOpen] = useState(false);
  const rolesHeadingId = useId();
  const membersHeadingId = useId();

  const { data: team, isLoading, isError } = useTeam(slug, teamId);
  const { data: boards } = useBoards(slug);
  const { stagesByRole } = usePipelineConfig(slug);
  const deactivate = useDeactivateTeam(slug);
  const removeMember = useRemoveTeamMember(slug);

  // A known role reads in words; a custom role is configuration and reads as configured.
  const roleLabel = (role: string) => t(`teams.roles.${role}`, { defaultValue: role });
  // Only the sample roles carry a description; any other role shows none rather than a raw key.
  const roleDescription = (role: string) => {
    const key = `teams.roleDescriptions.${role}`;
    return i18n.exists(key) ? t(key) : null;
  };

  const pipelineRoles = Object.entries(stagesByRole).map(([role, stage]) => ({
    role,
    stages: [stage.llm.stage].filter(Boolean),
  }));

  const boardName = team?.board_id
    ? boards?.find((b) => b.id === team.board_id)?.name
    : null;

  if (isLoading) {
    return <TeamDetailSkeleton />;
  }

  if (isError) {
    return (
      <div className="grid gap-[12px]">
        <BackToRunners slug={slug} />
        <div role="alert">
          <EmptyState title={t("teams.loadErrorTitle")} description={t("common.loadError")} />
        </div>
      </div>
    );
  }

  if (!team) {
    return (
      <div className="grid gap-[12px]">
        <BackToRunners slug={slug} />
        <EmptyState title={t("teams.notFoundTitle")} description={t("teams.notFoundHint")} />
      </div>
    );
  }

  const addMemberButton = (
    <Button size="sm" variant="outline" onClick={() => setAddOpen(true)}>
      <UserPlus aria-hidden="true" />
      {t("teams.addMember")}
    </Button>
  );
  const hasMembers = team.members.length > 0;

  return (
    <div className="grid gap-[var(--page-section-gap)] pb-[24px]">
      <div className="grid gap-[6px]">
        <BackToRunners slug={slug} />
        <PageHeader
          title={team.name}
          description={team.description || undefined}
          status={
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-ink-2">
              <span>
                <Figure className="text-figure text-foreground">{team.members.length}</Figure>{" "}
                {t("teams.memberWord", { count: team.members.length })}
              </span>
              <span aria-hidden="true" className="text-muted-foreground">
                ·
              </span>
              <span>
                {t("teams.boardScope")}: <span className="font-semibold text-foreground">{boardName ?? t("teams.allBoards")}</span>
              </span>
              <InfoTooltip text={t("teams.boardScopeTooltip")} side="bottom" />
            </p>
          }
          actions={
            team.slug ? (
              <ExportButton
                endpoint={`/workspaces/${slug}/teams/${team.slug}/export`}
                defaultFilename={`${team.slug}.valaris.team.json`}
                entityLabel={t("export.entity.team")}
              />
            ) : null
          }
        />
      </div>

      <section aria-labelledby={rolesHeadingId} className="grid">
        <SectionHeading id={rolesHeadingId} title={t("teams.roles_label")} count={pipelineRoles.length} />
        <RowList aria-labelledby={rolesHeadingId}>
          {pipelineRoles.map(({ role, stages }) => {
            const members = team.members.filter((m) => m.roles.includes(role));
            const nameId = `${rolesHeadingId}-${role}`;
            const description = roleDescription(role);
            return (
              <Row
                key={role}
                aria-labelledby={nameId}
                className="grid-cols-1 gap-y-[4px] py-[10px] sm:grid-cols-[minmax(0,14rem)_8rem_minmax(0,1fr)] sm:items-center sm:gap-x-[18px]"
              >
                <span className="inline-flex items-center gap-[2px]">
                  <span id={nameId} className="text-row font-semibold text-foreground">
                    {roleLabel(role)}
                  </span>
                  {description && <InfoTooltip text={description} side="bottom" />}
                </span>
                <span className="text-small">
                  {members.length > 0 ? (
                    <StatusLabel kind="done">{t("teams.filled")}</StatusLabel>
                  ) : (
                    <StatusLabel kind="idle">{t("teams.vacant")}</StatusLabel>
                  )}
                </span>
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-[14px] gap-y-[2px] text-small text-ink-2">
                  {members.map((member) => (
                    <span key={member.agent_id}>
                      <span className="font-semibold text-foreground">{member.agent_name}</span>{" "}
                      <span className="font-data text-figure">{member.agent_type}</span>
                    </span>
                  ))}
                  {stages.length > 0 && (
                    <span>
                      {t("teams.promptStages")}:{" "}
                      {stages.map((stage) => (
                        <code key={stage} className="font-data text-figure text-foreground">
                          {stage}
                        </code>
                      ))}
                    </span>
                  )}
                </span>
                {description && (
                  <p className="max-w-[72ch] text-small text-ink-2 sm:col-span-3">{description}</p>
                )}
              </Row>
            );
          })}
        </RowList>
      </section>

      <PipelineDiagram />

      <TeamCompositions
        currentRoles={team.members.flatMap((m) => m.roles)}
      />

      <section aria-labelledby={membersHeadingId} className="grid">
        <SectionHeading
          id={membersHeadingId}
          title={t("teams.membersTitle")}
          count={team.members.length}
          actions={hasMembers ? addMemberButton : undefined}
        />
        {!hasMembers ? (
          <EmptyState
            className="py-[16px]"
            title={t("teams.noMembersTitle")}
            description={t("teams.noMembersHint")}
            action={addMemberButton}
          />
        ) : (
          <RowList aria-labelledby={membersHeadingId}>
            {team.members.map((member) => (
              <Row
                key={member.agent_id}
                className="grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[18px] py-[6px]"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-x-[12px] gap-y-[2px]">
                  <span className="text-row font-semibold text-foreground">{member.agent_name}</span>
                  {member.roles.map((role) => {
                    const warning = member.role_warnings?.find(
                      (w) => w.role === role,
                    );
                    return (
                      <span key={role} className="inline-flex items-center gap-[6px] text-small text-ink-2">
                        {roleLabel(role)}
                        {warning && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span
                                role="img"
                                tabIndex={0}
                                aria-label={t("teams.roleWarnings.notInPipelineAria", { role })}
                                className="inline-grid size-[24px] place-items-center rounded-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                              >
                                <Lamp kind="waiting" />
                              </span>
                            </TooltipTrigger>
                            <TooltipContent side="top" variant="info">
                              {t("teams.roleWarnings.notInPipeline")}
                            </TooltipContent>
                          </Tooltip>
                        )}
                      </span>
                    );
                  })}
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-[30px] text-ink-2 hover:text-foreground"
                  onClick={() =>
                    removeMember.mutate({
                      teamId: team.id,
                      agentId: member.agent_id,
                    })
                  }
                  title={t("teams.removeMember")}
                  aria-label={t("a11y.agents.removeMemberNamed", { member: member.agent_name })}
                >
                  <X aria-hidden="true" />
                </Button>
              </Row>
            ))}
          </RowList>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-x-[18px] gap-y-[8px] border-t border-border pt-[14px]">
        <Link to={`/${slug}/runner/pipeline`} className={TEXT_LINK}>
          {t("prompts.title")}
        </Link>
        <Button
          variant="outline"
          className="text-failure hover:text-failure"
          onClick={() => {
            deactivate.mutate(team.id, {
              onSuccess: () => navigate(`/${slug}/runner/runners`),
            });
          }}
          disabled={deactivate.isPending}
        >
          <Trash2 aria-hidden="true" />
          {t("teams.deactivate")}
        </Button>
      </div>

      <AddTeamMemberDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        slug={slug}
        teamId={teamId}
        teamName={team.name}
        existingMembers={team.members}
      />
    </div>
  );
}

function TeamDetailSkeleton() {
  return (
    <SkeletonRegion className="grid gap-[var(--page-section-gap)]">
      <div className="grid gap-[10px]">
        <Skeleton className="h-[20px] w-[6rem]" />
        <Skeleton className="h-[34px] w-[16rem]" />
        <Skeleton className="h-[18px] w-[22rem] max-w-full" />
      </div>
      <div className="grid">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex min-h-[44px] items-center gap-[18px] border-b border-border">
            <Skeleton className="h-[16px] w-[25%]" />
            <Skeleton className="h-[14px] w-[15%]" />
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}
