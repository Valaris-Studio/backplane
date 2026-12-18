// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, UserPlus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAgentMetrics } from "../../hooks/useAgentMetrics";
import { useTeams, useCreateTeam, useAddTeamMember } from "../../hooks/useTeams";

interface BindRoleDialogProps {
  slug: string;
  /** The configured-but-unbound role to attach to a runner. */
  role: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Escape hatch when there's no runner to bind — opens the create wizard. */
  onCreateRunner: () => void;
}

// Bind a runner to a configured-but-unbound role, straight from the canvas gap
// lane. Picks an active runner and sends the UNION of its existing roles + this
// role — POST /teams/{id}/members REPLACES the member's whole role set, so a
// naive [role] would silently drop everything the runner already claims. A
// runner in no team gets the default team created first (mirrors the wizard's
// BindStep).
export function BindRoleDialog({
  slug,
  role,
  open,
  onOpenChange,
  onCreateRunner,
}: BindRoleDialogProps) {
  const { t } = useTranslation();
  const { data: metrics } = useAgentMetrics(slug);
  const { data: teams } = useTeams(slug);
  const createTeam = useCreateTeam(slug);
  const addMember = useAddTeamMember(slug);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);

  const activeRunners = useMemo(
    () => (metrics ?? []).filter((m) => m.is_active),
    [metrics],
  );

  const bind = () => {
    const runner = activeRunners.find((r) => r.agent_id === selectedAgentId);
    if (!runner) return;

    // Find the runner's membership across every team (first wins as edit target)
    // so we send the union against ITS current roles, not a blank set.
    const membership = teams
      ?.flatMap((team) => team.members.map((m) => ({ team, member: m })))
      .find((entry) => entry.member.agent_id === runner.agent_id);

    const nextRoles = membership
      ? Array.from(new Set([...membership.member.roles, role]))
      : [role];

    const doAdd = (teamId: string, teamName: string) =>
      addMember.mutate(
        {
          teamId,
          data: { agent_id: runner.agent_id, roles: nextRoles },
          memberName: runner.name,
          teamName,
        },
        { onSuccess: () => onOpenChange(false) },
      );

    if (membership) {
      doAdd(membership.team.id, membership.team.name);
    } else if (teams && teams.length > 0) {
      doAdd(teams[0]!.id, teams[0]!.name);
    } else {
      createTeam.mutate(
        { name: t("runner.launchWizard.defaultTeamName") },
        { onSuccess: (team) => doAdd(team.id, team.name) },
      );
    }
  };

  const pending = addMember.isPending || createTeam.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("pipelineGraph.canvas.bind.title", { role })}</DialogTitle>
          <DialogDescription>{t("pipelineGraph.canvas.bind.subtitle")}</DialogDescription>
        </DialogHeader>

        {activeRunners.length === 0 ? (
          <div className="flex flex-col items-start gap-[14px]" data-testid="bind-empty">
            <p className="text-body text-ink-2">
              {t("pipelineGraph.canvas.bind.emptyHint")}
            </p>
            <Button
              onClick={() => {
                onOpenChange(false);
                onCreateRunner();
              }}
              data-testid="bind-empty-create"
            >
              <UserPlus aria-hidden />
              {t("pipelineGraph.canvas.bind.createRunner")}
            </Button>
          </div>
        ) : (
          <>
            {/* Selection reads by weight, a 3:1 boundary and the check, never by hue alone. */}
            <div className="flex max-h-72 flex-col gap-[4px] overflow-y-auto p-[2px]">
              {activeRunners.map((runner) => {
                const selected = runner.agent_id === selectedAgentId;
                return (
                  <button
                    key={runner.agent_id}
                    type="button"
                    data-testid={`bind-runner-option-${runner.agent_id}`}
                    onClick={() => setSelectedAgentId(runner.agent_id)}
                    aria-pressed={selected}
                    className={cn(
                      "flex min-h-[44px] items-center justify-between gap-[8px] rounded-[var(--radius-cap)] border px-[12px] text-left text-body transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      selected
                        ? "border-control bg-surface-1 font-bold text-foreground ring-1 ring-control"
                        : "border-border font-medium text-ink-2 hover:border-control hover:bg-surface-1",
                    )}
                  >
                    <span className="truncate">{runner.name}</span>
                    {selected ? <Check className="size-[16px] shrink-0 text-foreground" aria-hidden /> : null}
                  </button>
                );
              })}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                {t("common.cancel")}
              </Button>
              <Button
                onClick={bind}
                disabled={!selectedAgentId || pending}
                data-testid="bind-confirm"
              >
                {pending ? t("common.saving") : t("pipelineGraph.canvas.bind.confirm")}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
