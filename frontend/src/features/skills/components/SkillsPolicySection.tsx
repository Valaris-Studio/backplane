// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { GraduationCap } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { InfoTooltip } from "@/components/shared/InfoTooltip";
import type { SkillsPolicy } from "@/features/agents/api/pipelineConfig";
import {
  useUpdateWorkspaceConfig,
  useWorkspaceConfig,
} from "@/features/agents/hooks/useWorkspaceConfig";
import { useWorkspaceAdmin } from "@/hooks/useWorkspaceAdmin";
import { workspaceConfigKeys } from "@/lib/query-keys";

const SKILLS_POLICIES: SkillsPolicy[] = ["reviewed", "trusted_team"];

interface Props {
  slug: string;
}

export function SkillsPolicySection({ slug }: Props) {
  const { t } = useTranslation();
  const titleId = useId();
  const queryClient = useQueryClient();
  const { isAdmin } = useWorkspaceAdmin(slug);
  const configQuery = useWorkspaceConfig(slug);
  const updateConfig = useUpdateWorkspaceConfig(slug);

  const storedPolicy = configQuery.data?.skills_policy ?? "reviewed";
  // While a save is in flight the select shows the choice being saved; a
  // failed save drops back to the stored value with no state to unwind.
  const shownPolicy = updateConfig.isPending
    ? (updateConfig.variables.skills_policy ?? storedPolicy)
    : storedPolicy;

  function savePolicy(chosenPolicy: string) {
    if (chosenPolicy === storedPolicy) return;
    updateConfig.mutate(
      { skills_policy: chosenPolicy as SkillsPolicy },
      {
        // Seed the cache with the PATCH response so the select does not fall
        // back to the old value while the invalidated config refetches.
        onSuccess: (savedConfig) =>
          queryClient.setQueryData(
            workspaceConfigKeys.byWorkspace(slug),
            savedConfig,
          ),
        onError: () => toast.error(t("skills.policy.saveError")),
      },
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-[var(--radius-md)] bg-primary/10">
            <GraduationCap className="h-5 w-5 text-primary" />
          </div>
          <div>
            {/* The info icon stays outside the title: the title labels the
                select, and the icon must not join that name. */}
            <div className="flex items-center gap-1.5">
              <CardTitle id={titleId}>{t("skills.policy.title")}</CardTitle>
              <InfoTooltip text={t("skills.policy.help")} side="bottom" />
            </div>
            <CardDescription>{t("skills.policy.description")}</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-2">
        {configQuery.isLoading ? (
          <Skeleton className="h-11 w-full sm:max-w-sm" />
        ) : (
          <>
            <Select value={shownPolicy} onValueChange={savePolicy}>
              <SelectTrigger
                aria-labelledby={titleId}
                disabled={!isAdmin || updateConfig.isPending}
                className="sm:max-w-sm"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SKILLS_POLICIES.map((policy) => (
                  <SelectItem key={policy} value={policy}>
                    {t(`skills.policy.options.${policy}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {t(`skills.policy.hints.${shownPolicy}`)}
            </p>
            {!isAdmin && (
              <p className="text-xs leading-relaxed text-muted-foreground">
                {t("skills.policy.adminOnly")}
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
