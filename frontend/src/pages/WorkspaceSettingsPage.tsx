// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowRight, Check, Hash, Link2, MoreVertical } from "lucide-react";
import { useTranslation } from "react-i18next";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SettingsSection } from "@/features/settings/components/SettingsSection";
import { SettingsSectionIndex, type SettingsSectionLink } from "@/features/settings/components/SettingsSectionIndex";
import { SettingsStatusSentence } from "@/features/settings/components/SettingsStatusSentence";
import { WebhooksSection } from "@/features/settings/components/WebhooksSection";
import { useScrollToLocationHash } from "@/features/settings/hooks/use-scroll-to-location-hash";
import { useWorkspaceAdmin } from "@/hooks/useWorkspaceAdmin";
import { IntegrationsPanel } from "@/features/integrations/components/IntegrationsPanel";
import { NotificationPreferences } from "@/features/notifications";
import { SkillsPolicySection } from "@/features/skills/components/SkillsPolicySection";
import { DangerZoneSection } from "@/features/workspaces/components/DangerZoneSection";
import { useWorkspaces } from "@/features/workspaces/api/use-workspaces";
import { useDocsBasePath } from "@/pages/documentation/use-docs-base-path";
import { copyTextToClipboard } from "@/lib/clipboard";

export function WorkspaceSettingsPage() {
  const { t } = useTranslation();
  const { slug } = useParams<{ slug: string }>();
  const { isAdmin, accessLost } = useWorkspaceAdmin(slug ?? "");
  const docsBasePath = useDocsBasePath();
  const { data: workspaces } = useWorkspaces();
  const workspace = workspaces?.find((w) => w.slug === slug);
  const [idCopied, setIdCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const canSeeWebhooks = Boolean(slug) && isAdmin && !accessLost;
  useScrollToLocationHash();

  function copyWorkspaceId() {
    if (!workspace) return;
    void copyTextToClipboard(workspace.id).then((copiedSuccessfully) => {
      if (!copiedSuccessfully) return;
      setIdCopied(true);
      window.setTimeout(() => setIdCopied(false), 1500);
    });
  }

  function copyWorkspaceLink() {
    if (!slug) return;
    const url = `${window.location.origin}/${slug}`;
    void copyTextToClipboard(url).then((copiedSuccessfully) => {
      if (!copiedSuccessfully) return;
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 1500);
    });
  }

  const sections: SettingsSectionLink[] = [
    { id: "integrations", label: t("integrations.title") },
    ...(canSeeWebhooks ? [{ id: "webhooks", label: t("webhooks.title") }] : []),
    { id: "skills-policy", label: t("skills.policy.title") },
    { id: "notifications", label: t("notifications.prefs.section.title") },
    { id: "mcp-setup", label: t("settings.sectionIndex.mcpSetup") },
    { id: "danger-zone", label: t("workspaces.danger.title") },
  ];

  return (
    <div className="max-w-[1120px] space-y-[18px]">
      {/* One row at every width: the page's only header action is a small menu, never a line of its own. */}
      <PageHeader
        className="flex-nowrap"
        title={t("settings.title")}
        actions={
          workspace ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label={t("workspaces.actions.more")}
                className="inline-flex size-[44px] items-center justify-center rounded-sm text-ink-2 transition-colors duration-150 ease-out hover:bg-surface-1 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:size-[36px]"
              >
                <MoreVertical aria-hidden className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={copyWorkspaceId} closeOnClick={false}>
                  {idCopied ? (
                    <Check aria-hidden className="mr-2 size-4 text-live" />
                  ) : (
                    <Hash aria-hidden className="mr-2 size-4" />
                  )}
                  {idCopied ? t("workspaces.actions.idCopied") : t("workspaces.actions.copyId")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={copyWorkspaceLink} closeOnClick={false}>
                  {linkCopied ? (
                    <Check aria-hidden className="mr-2 size-4 text-live" />
                  ) : (
                    <Link2 aria-hidden className="mr-2 size-4" />
                  )}
                  {linkCopied ? t("workspaces.actions.linkCopied") : t("workspaces.actions.copyLink")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null
        }
      />

      {slug ? <SettingsStatusSentence slug={slug} includeWebhooks={canSeeWebhooks} /> : null}

      <div className="grid items-start gap-x-[32px] gap-y-[24px] border-t border-border pt-[18px] xl:grid-cols-[216px_minmax(0,1fr)]">
        <SettingsSectionIndex
          sections={sections}
          className="xl:sticky xl:top-[calc(var(--topbar-height)+20px)] xl:max-h-[calc(100dvh-var(--topbar-height)-40px)] xl:overflow-y-auto xl:p-[4px]"
        />

        <div className="min-w-0 space-y-[36px] xl:border-l xl:border-border xl:pl-[32px]">
          {slug ? <IntegrationsPanel slug={slug} /> : null}

          {canSeeWebhooks && slug ? <WebhooksSection key={slug} slug={slug} /> : null}

          {slug ? <SkillsPolicySection slug={slug} /> : null}

          {slug ? <NotificationPreferences slug={slug} /> : null}

          {/* MCP install/config moved to docs; personal keys to the account menu */}
          <SettingsSection
            id="mcp-setup"
            title={t("settings.docsPointer.title")}
            description={t("settings.docsPointer.description")}
          >
            <Link
              to={`${docsBasePath}/installing-the-mcp-server`}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-sm text-body font-semibold text-foreground underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 ease-out hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:min-h-0"
            >
              {t("settings.docsPointer.link")}
              <ArrowRight aria-hidden className="size-4" />
            </Link>
          </SettingsSection>

          {slug ? <DangerZoneSection slug={slug} /> : null}
        </div>
      </div>
    </div>
  );
}
