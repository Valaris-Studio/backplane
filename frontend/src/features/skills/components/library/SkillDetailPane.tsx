// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Lamp, Prose, StatusLabel } from "@/components/signal";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import {
  useApprovals,
  useDecideApproval,
} from "@/features/approvals/hooks/useApprovals";
import { isApiError } from "@/lib/api-error";
import { resolveApiErrorMessage } from "@/lib/localized-errors";
import { skillKeys } from "@/lib/query-keys";
import {
  hasToolsets,
  isBinarySkillFile,
  type Skill,
  type SkillImportRequest,
  type SkillVersionMeta,
} from "@/types/skill";
import {
  skillVersionFileUrl,
  useArchiveSkill,
  useSkill,
  useSkillVersion,
  useUnarchiveSkill,
} from "../../api/use-skills";
import { SkillBinaryFileList } from "../SkillBinaryFileList";
import { SkillEditorDialog } from "../SkillEditorDialog";
import { SkillHistoryPanel } from "../SkillHistoryPanel";
import { withoutFrontmatter } from "./library-rows";
import { originKindOf } from "./skill-origin";
import { SkillOriginBlock } from "./SkillOriginBlock";
import { SkillOriginBadge } from "./SkillOriginMark";
import { UseSkillPanel } from "./UseSkillPanel";

const SKILL_ENTRY_FILE = "SKILL.md";
// A notice is a lamp beside its words; the colour stays on the lamp so the sentence keeps body contrast.
const NOTICE_CLASS = "flex items-start gap-2.5 text-body leading-6 text-ink-2";
// Roughly the origin block's own height, so it does not push the page down
// when the skill's read arrives.
const ORIGIN_PLACEHOLDER_CLASS = "h-[8.5rem] w-full";

/** The version a publisher would publish next: the newest draft or
 * proposal, else simply the newest. */
function versionAwaitingPublication(versions: SkillVersionMeta[]) {
  const newestFirst = [...versions].sort((a, b) => b.version - a.version);
  const waiting = newestFirst.find(
    (version) => version.status === "draft" || version.status === "proposed",
  );
  return (waiting ?? newestFirst[0])?.version ?? null;
}

interface SkillDetailPaneProps {
  slug: string;
  skill: Skill;
  canWriteSkills: boolean;
  canImportSkills: boolean;
  /** Hands an import to the page's dialog: "Get update as draft". */
  onImportFrom?: (request: SkillImportRequest) => void;
  /** The skill no longer exists, though the list it came from had it. */
  onGone: () => void;
}

export function SkillDetailPane({
  slug,
  skill,
  canWriteSkills,
  canImportSkills,
  onImportFrom,
  onGone,
}: SkillDetailPaneProps) {
  const { t, i18n } = useTranslation();
  const [newVersionOpen, setNewVersionOpen] = useState(false);
  const archiveSkill = useArchiveSkill(slug);
  const unarchiveSkill = useUnarchiveSkill(slug);

  const detailQuery = useSkill(slug, skill.slug);
  // Discarding a skill's only draft empties it: there is nothing left to
  // show, and no error to report either.
  const skillIsGone =
    isApiError(detailQuery.error) && detailQuery.error.status === 404;
  useEffect(() => {
    if (skillIsGone) onGone();
  }, [skillIsGone, onGone]);
  const latestVersionNumber = detailQuery.data?.versions.length
    ? Math.max(...detailQuery.data.versions.map((v) => v.version))
    : null;

  // A skill nobody has published yet still has something to read: its newest
  // version. Tying the preview to the published version left that pane empty.
  const isUnpublished = skill.latest_published_version === null;
  const versionQuery = useSkillVersion(
    slug,
    skill.slug,
    skill.latest_published_version ?? latestVersionNumber,
  );

  // A new draft starts from the LATEST version by number, including an
  // unpublished draft, not from the latest published one the preview shows.
  const draftSourceQuery = useSkillVersion(
    slug,
    newVersionOpen ? skill.slug : null,
    newVersionOpen ? latestVersionNumber : null,
  );

  // Absent key ⇒ no warnings: the field is a backend lint, not a contract
  // every payload carries.
  const lintWarnings = detailQuery.data?.lint_warnings ?? [];
  const importedSource = detailQuery.data?.source ?? null;

  const shownVersion = versionQuery.data;
  const textFiles =
    shownVersion?.files.filter((f) => !isBinarySkillFile(f)) ?? [];
  const binaryFiles = shownVersion?.files.filter(isBinarySkillFile) ?? [];
  // SKILL.md is the open-standard entry point.
  const entryFile =
    textFiles.find((f) => f.path === SKILL_ENTRY_FILE) ?? textFiles[0];
  const shownMarkdown =
    typeof entryFile?.content === "string"
      ? entryFile.path === SKILL_ENTRY_FILE
        ? withoutFrontmatter(entryFile.content)
        : entryFile.content
      : undefined;

  const approvalsQuery = useApprovals(slug);
  const decideApproval = useDecideApproval(slug);
  const queryClient = useQueryClient();

  // A proposed version is only actionable through its gating approval: match
  // on category + payload slug so an unrelated pending skill_publication in
  // the workspace cannot light up this skill's pane.
  const pendingProposal = useMemo(() => {
    const hasProposedVersion = detailQuery.data?.versions.some(
      (version) => version.status === "proposed",
    );
    if (!hasProposedVersion) return null;
    return (
      approvalsQuery.data?.find(
        (approval) =>
          approval.category === "skill_publication" &&
          approval.status === "pending" &&
          approval.action_payload.slug === skill.slug,
      ) ?? null
    );
  }, [skill.slug, detailQuery.data, approvalsQuery.data]);

  function decideProposal(decision: "approved" | "rejected") {
    if (!pendingProposal || decideApproval.isPending) return;
    const decidedSkillSlug = skill.slug;
    decideApproval.mutate(
      {
        approvalId: pendingProposal.id,
        decision,
        // Stored on the approval, never rendered from the catalog: a plain
        // English trace of which surface decided it, not a translated string.
        reason: "decided from skills library",
      },
      {
        // Deciding publishes or rejects the version, so the skills queries
        // this screen renders from go stale. The shared approvals hook knows
        // nothing about skills: the invalidation belongs at the callsite.
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: skillKeys.all(slug) });
          queryClient.invalidateQueries({
            queryKey: skillKeys.detail(slug, decidedSkillSlug),
          });
        },
      },
    );
  }

  return (
    <>
      <div className="space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
            <h2
              tabIndex={-1}
              className="font-display text-[22px] leading-[28px] font-semibold tracking-[-0.01em] break-words text-balance text-foreground outline-none"
            >
              {skill.name}
            </h2>
            <SkillOriginBadge origin={skill.origin} />
            {skill.archived_at && (
              <StatusLabel kind="idle" className="text-small">
                {t("skills.archive.archivedBadge")}
              </StatusLabel>
            )}
            {hasToolsets(skill) &&
              skill.toolsets.map((toolsetId) => (
                <span
                  key={toolsetId}
                  data-testid="skill-toolset-chip"
                  className="font-data text-figure text-ink-2"
                >
                  {toolsetId}
                </span>
              ))}
          </div>
          {canWriteSkills && (
            <div className="flex shrink-0 gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                // Until the detail loads, "latest version" is unknown:
                // opening now would prefill from nothing.
                disabled={!detailQuery.data}
                onClick={() => {
                  setNewVersionOpen(true);
                  // A previous failed prefill leaves the query in error with
                  // retries off; re-opening retries it.
                  if (draftSourceQuery.isError) draftSourceQuery.refetch();
                }}
              >
                {t("skills.authoring.newVersion")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={archiveSkill.isPending || unarchiveSkill.isPending}
                onClick={() =>
                  skill.archived_at
                    ? unarchiveSkill.mutate(skill.slug)
                    : archiveSkill.mutate(skill.slug)
                }
              >
                {skill.archived_at
                  ? t("skills.archive.unarchive")
                  : t("skills.archive.archive")}
              </Button>
            </div>
          )}
        </div>
        {draftSourceQuery.isError && (
          <p className="text-body text-failure">
            {resolveApiErrorMessage(draftSourceQuery.error, t, i18n)}
          </p>
        )}
        <p className="max-w-[65ch] text-body text-ink-2">{skill.description}</p>
      </div>

      {lintWarnings.length > 0 && (
        <p
          role="status"
          data-testid="skill-lint-warnings"
          className={NOTICE_CLASS}
        >
          <Lamp kind="waiting" className="mt-[0.45em]" />
          <span>
            {t("skills.detail.lintWarnings", {
              tools: lintWarnings.join(", "),
            })}
          </span>
        </p>
      )}

      {pendingProposal && (
        <div
          role="status"
          className="space-y-3 rounded-sm bg-surface-1 px-3.5 py-3 shadow-[inset_0_0_0_1px_var(--color-control)]"
        >
          <p className={NOTICE_CLASS}>
            <Lamp kind="waiting" className="mt-[0.45em]" />
            <span className="text-foreground">
              {t(
                canWriteSkills
                  ? "skills.proposal.pendingBanner"
                  : "skills.proposal.pendingBannerNoRights",
                { version: pendingProposal.action_payload.version },
              )}
            </span>
          </p>
          {canWriteSkills && (
            <div className="flex flex-wrap gap-2 pl-[1.4rem]">
              <Button
                type="button"
                size="sm"
                disabled={decideApproval.isPending}
                onClick={() => decideProposal("approved")}
              >
                {t("skills.proposal.approve")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={decideApproval.isPending}
                onClick={() => decideProposal("rejected")}
              >
                {t("skills.proposal.reject")}
              </Button>
            </div>
          )}
        </div>
      )}

      {isUnpublished && (
        <p role="status" className={NOTICE_CLASS}>
          <Lamp kind="idle" className="mt-[0.45em]" />
          <span>{t("skills.detail.notPublished")}</span>
        </p>
      )}

      {importedSource ? (
        <SkillOriginBlock
          workspaceSlug={slug}
          skillSlug={skill.slug}
          archived={skill.archived_at !== null}
          source={importedSource}
          storedCheck={detailQuery.data?.upstream_check ?? null}
          canImportSkills={canImportSkills}
          onImportFrom={onImportFrom}
        />
      ) : (
        originKindOf(skill.origin) === "github" &&
        detailQuery.isLoading && (
          <Skeleton className={ORIGIN_PLACEHOLDER_CLASS} />
        )
      )}

      <UseSkillPanel
        workspaceSlug={slug}
        skill={skill}
        versionToPublish={
          detailQuery.data
            ? versionAwaitingPublication(detailQuery.data.versions)
            : null
        }
        canWriteSkills={canWriteSkills}
      />

      {isUnpublished && shownVersion && (
        <p className="text-small text-muted-foreground">
          {t("skills.detail.showingVersion", {
            version: shownVersion.version,
            status: t(`skills.status.${shownVersion.status}`).toLocaleLowerCase(
              i18n.language,
            ),
          })}
        </p>
      )}

      {versionQuery.isLoading || (isUnpublished && detailQuery.isLoading) ? (
        <SkeletonRegion
          label={t("skills.detail.loading")}
          className="space-y-3 rounded-sm bg-paper px-5 py-6 sm:px-8"
        >
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </SkeletonRegion>
      ) : shownMarkdown !== undefined ? (
        // What a person wrote for agents reads in the prose voice, on paper.
        <div className="rounded-sm bg-paper px-5 py-6 shadow-[0_1px_0_var(--color-paper-rule)] sm:px-8 sm:py-7">
          <Prose>
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{shownMarkdown}</ReactMarkdown>
          </Prose>
        </div>
      ) : null}

      {/* The .zip of the version agents receive is in the Use panel; a
          draft's is on its own History row. */}
      {shownVersion && (
        <SkillBinaryFileList
          files={binaryFiles}
          downloadUrlFor={(file) =>
            skillVersionFileUrl(slug, skill.slug, shownVersion.version, file.path)
          }
        />
      )}

      <SkillHistoryPanel
        slug={slug}
        skillSlug={skill.slug}
        latestPublishedVersion={skill.latest_published_version}
        canWriteSkills={canWriteSkills}
      />

      {/* Mounted only once the source files are loaded (or the skill has no
          versions yet), so the state initializers see the pre-fill. */}
      {canWriteSkills &&
        newVersionOpen &&
        (latestVersionNumber === null || draftSourceQuery.data) && (
          <SkillEditorDialog
            slug={slug}
            mode="new-version"
            skillSlug={skill.slug}
            initialFiles={draftSourceQuery.data?.files ?? []}
            onClose={() => setNewVersionOpen(false)}
          />
        )}
    </>
  );
}
