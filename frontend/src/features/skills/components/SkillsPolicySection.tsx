// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { InfoTooltip } from "@/components/shared/InfoTooltip";
import { SettingsSection } from "@/features/settings/components/SettingsSection";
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

  // The help icon sits after the description, outside the title: the title
  // names the select, and the icon must not join that name.
  return (
    <SettingsSection
      id="skills-policy"
      headingId={titleId}
      title={t("skills.policy.title")}
      description={
        <p>
          {t("skills.policy.description")}{" "}
          <span className="inline-flex translate-y-[0.15em] align-baseline">
            <InfoTooltip text={t("skills.policy.help")} side="bottom" />
          </span>
        </p>
      }
    >
      {configQuery.isLoading ? (
        <Skeleton className="h-10 w-full sm:max-w-sm" />
      ) : (
        <div className="space-y-2">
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
          <p className="max-w-[65ch] text-small text-ink-2">
            {t(`skills.policy.hints.${shownPolicy}`)}
          </p>
          {!isAdmin && (
            <p className="max-w-[65ch] text-small text-muted-foreground">
              {t("skills.policy.adminOnly")}
            </p>
          )}
        </div>
      )}
    </SettingsSection>
  );
}
