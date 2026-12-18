// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { type ComponentProps, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Archive, ArrowLeft, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/layout/PageHeader";
import { TabNav } from "@/components/layout/TabNav";
import { Figure, StatusLabel } from "@/components/signal";
import { useWorkspaceAdmin } from "@/hooks/useWorkspaceAdmin";
import { useDuplicateLoopTemplate } from "../hooks/useLoopTemplateList";
import { ArchiveTemplateDialog } from "./ArchiveTemplateDialog";
import { useLoopTemplateDetail } from "../hooks/useLoopTemplateDetail";
import {
  TemplateDraftProvider,
  useTemplateDraftContext,
} from "../hooks/TemplateDraftProvider";
import { LoopTemplateNameField } from "./LoopTemplateNameField";
import { LoopTemplatePublishAction } from "./LoopTemplatePublishAction";
import { TemplateSaveStatus } from "./TemplateSaveStatus";
import { TemplateReadOnlyBanner } from "./TemplateReadOnlyBanner";
import { TemplateLeaveGuard } from "./TemplateLeaveGuard";
import { LoopTemplateProfileTab } from "./LoopTemplateProfileTab";
import { LoopTemplatePromptsTab } from "./LoopTemplatePromptsTab";
import { LoopTemplateSlotsTab } from "./LoopTemplateSlotsTab";
import { LoopTemplateRailsTab } from "./LoopTemplateRailsTab";
import { LoopTemplateContractTab } from "./LoopTemplateContractTab";
import { LoopTemplateVersionsTab } from "./LoopTemplateVersionsTab";
import { LoopTemplateSharingTab } from "./LoopTemplateSharingTab";

// The detail SHELL: identity header, gated actions, and route-driven sub-tabs.

export const LOOP_TEMPLATE_TABS = [
  "profile",
  "prompts",
  "slots",
  "rails",
  "contract",
  "versions",
  "sharing",
] as const;

export type LoopTemplateTab = (typeof LOOP_TEMPLATE_TABS)[number];

const DEFAULT_TAB: LoopTemplateTab = "profile";

function resolveTab(segment: string | undefined): LoopTemplateTab {
  // An unknown segment renders the profile rather than a 404: the tab list is
  // presentation, and a stale bookmark should still show the template.
  return LOOP_TEMPLATE_TABS.includes(segment as LoopTemplateTab)
    ? (segment as LoopTemplateTab)
    : DEFAULT_TAB;
}

const BACK_LINK =
  "inline-flex min-h-[44px] items-center gap-1.5 rounded-sm text-body font-semibold text-ink-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/**
 * The header Publish button, bound to the shell's draft store.
 *
 * Its own component for the same reason as `TemplateLeaveGuard`: the shell
 * RENDERS the provider and therefore cannot read the store it is creating, and
 * the publish action must flush the debounced draft before the server freezes
 * it into a version.
 */
function PublishFromHeader(
  props: Omit<
    ComponentProps<typeof LoopTemplatePublishAction>,
    "onBeforePublish"
  >,
) {
  const { flush } = useTemplateDraftContext();
  return <LoopTemplatePublishAction {...props} onBeforePublish={flush} />;
}

function BackToLoops({ slug }: { slug: string }) {
  const { t } = useTranslation();
  return (
    <Link to={`/${slug}/runner/loops`} className={BACK_LINK}>
      <ArrowLeft className="size-[16px]" aria-hidden="true" />
      {t("runnerTabs.loops")}
    </Link>
  );
}

export function LoopTemplateDetailPage() {
  const { slug = "", templateRef = "", tab } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isAdmin } = useWorkspaceAdmin(slug);

  // The manager's own header: name, emoji and tagline are all draft-editable,
  // so it reads the draft half the editor below it writes; otherwise a rename
  // shows the old name in the header while the editor shows the new one.
  const { data: template, isLoading } = useLoopTemplateDetail(
    slug,
    templateRef,
    true,
  );
  const duplicate = useDuplicateLoopTemplate(slug);
  const [confirmingArchive, setConfirmingArchive] = useState(false);

  const activeTab = resolveTab(tab);
  const templateBase = `/${slug}/runner/loops/${templateRef}`;

  // The tab bar marks the current tab from the URL, so a bare or stale URL is
  // replaced by the one it already renders: the profile.
  if (tab !== activeTab) {
    return <Navigate to={`${templateBase}/${activeTab}`} replace />;
  }

  if (isLoading || !template) {
    return (
      <SkeletonRegion className="grid gap-[14px]">
        <div data-testid="loop-template-detail-loading" className="grid gap-[10px]">
          <Skeleton className="h-[20px] w-[6rem]" />
          <Skeleton className="h-[34px] w-[18rem]" />
          <Skeleton className="h-[18px] w-[26rem] max-w-full" />
        </div>
        <Skeleton className="h-[36px] w-full" />
      </SkeletonRegion>
    );
  }

  // System templates are CODE-defined: there is no row to archive, so the
  // action is absent rather than present-and-failing.
  const canArchive = isAdmin && !template.is_system;
  // Publish is the only action that bumps a version, and a system template is
  // code-defined: same gate as Archive, for the same reason.
  const canPublish = isAdmin && !template.is_system;

  function handleDuplicate() {
    duplicate.mutate({ ref: templateRef }, {
      onSuccess: (created) =>
        navigate(`/${slug}/runner/loops/${created.id}`, { replace: true }),
    });
  }

  return (
    // One store for the whole open template, above BOTH the header indicator
    // and the tab bodies. The key is the template identity: navigating to a
    // different template must mount a fresh store rather than carry one
    // template's dirty draft into another.
    <TemplateDraftProvider
      key={`${slug}:${templateRef}`}
      slug={slug}
      templateRef={templateRef}
    >
      <TemplateLeaveGuard stayWithin={templateBase} />
      <div className="flex flex-col gap-[18px] pb-[24px]">
        <div className="grid gap-[6px]">
          <BackToLoops slug={slug} />
          <div data-testid="loop-template-detail-header">
            <PageHeader
              compact
              title={
                <span className="inline-flex max-w-full items-baseline gap-[10px]">
                  {template.profile?.emoji && (
                    <span aria-hidden="true" className="shrink-0 text-[22px]">
                      {template.profile.emoji}
                    </span>
                  )}
                  <span className="min-w-0">
                    <LoopTemplateNameField name={template.name} />
                  </span>
                </span>
              }
              description={template.profile?.tagline || undefined}
              status={
                <div className="flex flex-wrap items-center gap-x-[14px] gap-y-[6px] text-small text-ink-2">
                  <Figure className="text-figure text-foreground">
                    {t("loopTemplates.versions.versionLabel", { version: template.version })}
                  </Figure>
                  {template.is_system && <span>{t("loopTemplates.detail.system")}</span>}
                  {template.has_unpublished_changes && (
                    <span data-testid="loop-template-draft-pill">
                      <StatusLabel kind="waiting">{t("loopTemplates.detail.unpublished")}</StatusLabel>
                    </span>
                  )}
                  <TemplateSaveStatus />
                </div>
              }
              actions={
                <>
                  <PublishFromHeader
                    slug={slug}
                    templateRef={templateRef}
                    version={template.version}
                    canPublish={canPublish}
                    onNavigateToTab={(nextTab) => navigate(`${templateBase}/${nextTab}`)}
                  />
                  {isAdmin && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleDuplicate}
                      disabled={duplicate.isPending}
                      data-testid="loop-template-detail-duplicate"
                    >
                      <Copy aria-hidden="true" />
                      {t("loopTemplates.library.duplicate")}
                    </Button>
                  )}
                  {canArchive && (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setConfirmingArchive(true)}
                      data-testid="loop-template-detail-archive"
                    >
                      <Archive aria-hidden="true" />
                      {t("loopTemplates.library.archive")}
                    </Button>
                  )}
                </>
              }
            />
          </div>
        </div>

        <ArchiveTemplateDialog
          slug={slug}
          target={
            confirmingArchive
              ? { ref: templateRef, name: template.name }
              : null
          }
          onClose={() => setConfirmingArchive(false)}
        />

        <TemplateReadOnlyBanner />

        {/* Sub-tabs are ROUTES (operator Direction), so every tab is
            deep-linkable and the back button walks them. */}
        <TabNav
          wrap
          label={t("loopTemplates.detail.tabsLabel")}
          basePath={templateBase}
          tabs={LOOP_TEMPLATE_TABS.map((name) => ({
            path: name,
            label: t(`loopTemplates.detail.tabs.${name}`),
          }))}
        />

        <div data-testid={`loop-template-tabpanel-${activeTab}`}>
          {activeTab === "profile" ? (
            <LoopTemplateProfileTab slug={slug} templateRef={templateRef} />
          ) : activeTab === "prompts" ? (
            <LoopTemplatePromptsTab slug={slug} templateRef={templateRef} />
          ) : activeTab === "slots" ? (
            <LoopTemplateSlotsTab slug={slug} templateRef={templateRef} />
          ) : activeTab === "rails" ? (
            <LoopTemplateRailsTab slug={slug} templateRef={templateRef} />
          ) : activeTab === "contract" ? (
            <LoopTemplateContractTab slug={slug} templateRef={templateRef} />
          ) : activeTab === "versions" ? (
            <LoopTemplateVersionsTab slug={slug} templateRef={templateRef} />
          ) : (
            <LoopTemplateSharingTab slug={slug} templateRef={templateRef} />
          )}
        </div>
      </div>
    </TemplateDraftProvider>
  );
}
