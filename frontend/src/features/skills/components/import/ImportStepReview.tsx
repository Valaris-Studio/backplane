// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DialogFooter } from "@/components/ui/dialog";
import { copyTextToClipboard } from "@/lib/clipboard";
import { formatBytes } from "@/lib/format";
import { resolveApiErrorMessage } from "@/lib/localized-errors";
import { cn } from "@/lib/utils";
import type { SkillImportReceipt } from "@/types/skill";
import { useDiscardSkillDraft } from "../../api/use-skill-import";
import { usePublishSkillVersion } from "../../api/use-skills";
import { SkillVersionDiff } from "../SkillVersionDiff";
import { cautionStripClassName, ImportStepLayout } from "./ImportStepLayout";
import type { LandedImport } from "./use-skill-import-flow";

const COMMIT_SHORT_LENGTH = 7;
// GitHub's answer for a repository whose licence it cannot classify.
const UNCLASSIFIED_LICENCE = "NOASSERTION";

interface ImportStepReviewProps {
  workspaceSlug: string;
  landed: LandedImport;
  /** The skill's published version, when it has one. */
  publishedVersion: number | null;
  /** Null while the person's rights are still loading. */
  mayPublish: boolean | null;
  onKeepDraft: () => void;
  /** Closes the dialog on the skill, with nothing more to say about it. */
  onOpenSkill: () => void;
  onDiscarded: () => void;
}

function statedLicence(receipt: SkillImportReceipt) {
  const { declared, repo_spdx: repositoryLicence } = receipt.license;
  if (declared) return declared;
  return repositoryLicence && repositoryLicence !== UNCLASSIFIED_LICENCE
    ? repositoryLicence
    : null;
}

/** The draft has already landed when this step shows: it reads the receipt
 * back and offers what to do with the draft. */
export function ImportStepReview({
  workspaceSlug,
  landed,
  publishedVersion,
  mayPublish,
  onKeepDraft,
  onOpenSkill,
  onDiscarded,
}: ImportStepReviewProps) {
  const { t, i18n } = useTranslation();
  const { receipt, repository } = landed;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const publishVersion = usePublishSkillVersion(workspaceSlug);
  const discardDraft = useDiscardSkillDraft(workspaceSlug);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const { name, slug: skillSlug } = receipt.skill;
  const { version } = receipt;
  const commit = receipt.commit.slice(0, COMMIT_SHORT_LENGTH);
  const requestInFlight = publishVersion.isPending || discardDraft.isPending;

  function publish() {
    publishVersion.mutate(
      { skillSlug, version },
      {
        onSuccess: () => {
          toast.success(t("skills.import.review.published", { version, name }));
          onOpenSkill();
        },
        onError: (error) => toast.error(resolveApiErrorMessage(error, t, i18n)),
      },
    );
  }

  function discard() {
    discardDraft.mutate(
      { skillSlug, version },
      {
        onSuccess: () => {
          toast.success(t("skills.import.review.discarded"));
          onDiscarded();
        },
        // Someone published it meanwhile: the review stays, on a version
        // that is no longer a draft to discard.
        onError: (error) => {
          setConfirmingDiscard(false);
          toast.error(resolveApiErrorMessage(error, t, i18n));
        },
      },
    );
  }

  async function copySkillLink() {
    const skillUrl = new URL(
      `/${workspaceSlug}/skills?skill=${encodeURIComponent(skillSlug)}`,
      window.location.origin,
    );
    if (await copyTextToClipboard(skillUrl.toString())) {
      toast.success(t("skills.import.review.linkCopied"));
    } else {
      toast.error(t("common.clipboard.manualCopyError"));
    }
  }

  if (receipt.status === "unchanged") {
    return (
      <ImportStepLayout
        footer={
          <DialogFooter>
            <Button type="button" onClick={onOpenSkill}>
              {t("skills.import.review.openSkill")}
            </Button>
          </DialogFooter>
        }
      >
        <div className="space-y-1.5">
          <h3
            ref={headingRef}
            tabIndex={-1}
            className="text-base font-semibold text-foreground focus:outline-none"
          >
            {t("skills.import.review.unchanged.title")}
          </h3>
          <p className="text-sm leading-6 text-muted-foreground">
            {t("skills.import.review.unchanged.body", { name })}
          </p>
        </div>
      </ImportStepLayout>
    );
  }

  const isNewVersion = receipt.status === "new_version";
  const licence = statedLicence(receipt);
  const unlistedLinks = receipt.outbound_urls_total - receipt.outbound_urls.length;
  const unlistedCommands =
    receipt.shell_commands_total - receipt.shell_commands.length;
  const showsChanges = isNewVersion && receipt.diff_from_version !== null;
  const hasDetailRows =
    showsChanges ||
    receipt.excluded.length > 0 ||
    receipt.outbound_urls.length > 0 ||
    receipt.shell_commands.length > 0 ||
    receipt.warnings.length > 0;

  return (
    <ImportStepLayout
      footer={
        <div className="space-y-3">
          {mayPublish === false && (
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <p className="text-sm text-muted-foreground">
                {t("skills.import.review.needsPublisher")}
              </p>
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto px-0"
                onClick={() => void copySkillLink()}
              >
                {t("skills.import.review.copyLink")}
              </Button>
            </div>
          )}
          <DialogFooter className="sm:justify-between">
            <Button
              type="button"
              variant="ghost"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              disabled={requestInFlight}
              onClick={() => setConfirmingDiscard(true)}
            >
              {t("skills.import.review.discard")}
            </Button>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button
                type="button"
                variant={mayPublish ? "outline" : "default"}
                disabled={requestInFlight}
                onClick={onKeepDraft}
              >
                {t("skills.import.review.keepDraft")}
              </Button>
              {mayPublish && (
                <Button
                  type="button"
                  disabled={requestInFlight}
                  onClick={publish}
                >
                  {t("skills.import.review.publish")}
                </Button>
              )}
            </div>
          </DialogFooter>
        </div>
      }
    >
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3
            ref={headingRef}
            tabIndex={-1}
            className="text-base font-semibold text-foreground focus:outline-none"
          >
            {isNewVersion
              ? t("skills.import.review.newVersion.title")
              : t("skills.import.review.created.title")}
          </h3>
          <Badge variant="outline">
            {t("skills.import.review.draftVersion", { version })}
          </Badge>
        </div>
        <p className="text-sm leading-6 text-muted-foreground">
          {!isNewVersion
            ? t("skills.import.review.created.body", {
                name,
                source: repository,
                commit,
              })
            : publishedVersion !== null
              ? t("skills.import.review.newVersion.body", {
                  version,
                  name,
                  commit,
                  published: publishedVersion,
                })
              : t("skills.import.review.newVersion.bodyUnpublished", {
                  version,
                  name,
                  commit,
                })}
        </p>
      </div>

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-muted-foreground">
          {t("skills.import.errors.slugLabel")}
        </dt>
        <dd>
          <code className="break-all font-mono text-xs text-foreground">
            {skillSlug}
          </code>
        </dd>
        <dt className="text-muted-foreground">
          {t("skills.import.review.files.label")}
        </dt>
        <dd className="text-foreground">
          {t("skills.import.review.files.summary", {
            count: receipt.files,
            size: formatBytes(receipt.bytes),
          })}
          {receipt.binary_files > 0 &&
            t("skills.import.review.files.binary", {
              count: receipt.binary_files,
            })}
        </dd>
        {licence && (
          <>
            <dt className="text-muted-foreground">
              {t("skills.import.review.licence.label")}
            </dt>
            <dd className="break-words text-foreground">{licence}</dd>
          </>
        )}
      </dl>

      <div
        className={cn(
          "divide-y divide-border/60",
          hasDetailRows && "border-y border-border/60",
        )}
      >
        {showsChanges && (
          <ReceiptDisclosure
            label={t("skills.import.review.changes.label", {
              version: receipt.diff_from_version,
            })}
            initiallyOpen
          >
            <SkillVersionDiff
              id={`import-diff-${skillSlug}-${version}`}
              slug={workspaceSlug}
              skillSlug={skillSlug}
              version={version}
              previousVersion={receipt.diff_from_version}
            />
          </ReceiptDisclosure>
        )}

        {receipt.excluded.length > 0 && (
          <ReceiptDisclosure
            label={t("skills.import.review.leftOut.label")}
            count={receipt.excluded.length}
            needsAttention
            initiallyOpen={receipt.incomplete}
          >
            {receipt.incomplete && (
              <p className={cautionStripClassName}>
                {t("skills.import.review.leftOut.incomplete")}
              </p>
            )}
            <ul className="space-y-1.5">
              {receipt.excluded.map((file) => (
                <li
                  key={file.path}
                  className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs"
                >
                  <span className="break-all font-mono text-foreground">
                    {file.path}
                  </span>
                  <span className="tabular-nums text-muted-foreground">
                    {formatBytes(file.size)}
                  </span>
                  <span className="text-muted-foreground">
                    {file.reason === "over_file_limit"
                      ? t("skills.import.review.leftOut.overFileLimit")
                      : t("skills.import.review.leftOut.excludedByCaller")}
                  </span>
                  {file.role === "icon" && (
                    <Badge variant="secondary" size="sm">
                      {t("skills.import.review.leftOut.icon")}
                    </Badge>
                  )}
                </li>
              ))}
            </ul>
          </ReceiptDisclosure>
        )}

        {receipt.outbound_urls.length > 0 && (
          <ReceiptDisclosure
            label={t("skills.import.review.links.label")}
            count={receipt.outbound_urls_total}
          >
            <p className="text-sm text-muted-foreground">
              {t("skills.import.review.links.intro")}
            </p>
            {/* Plain text on purpose: nothing here was checked, so nothing
                here is one click away from being opened. */}
            <ul className="space-y-1">
              {receipt.outbound_urls.map((url) => (
                <li
                  key={url}
                  className="select-all break-all font-mono text-xs text-foreground"
                >
                  {url}
                </li>
              ))}
            </ul>
            {unlistedLinks > 0 && (
              <p className="text-xs text-muted-foreground">
                {t("skills.import.review.links.more", { count: unlistedLinks })}
              </p>
            )}
          </ReceiptDisclosure>
        )}

        {receipt.shell_commands.length > 0 && (
          <ReceiptDisclosure
            label={t("skills.import.review.commands.label")}
            count={receipt.shell_commands_total}
          >
            <p className="text-sm text-muted-foreground">
              {t("skills.import.review.commands.intro")}
            </p>
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-[var(--radius-md)] border border-border/60 bg-[color:var(--color-surface-1)] p-2.5 font-mono text-xs text-foreground">
              {receipt.shell_commands.join("\n")}
            </pre>
            {unlistedCommands > 0 && (
              <p className="text-xs text-muted-foreground">
                {t("skills.import.review.commands.more", {
                  count: unlistedCommands,
                })}
              </p>
            )}
          </ReceiptDisclosure>
        )}

        {receipt.warnings.length > 0 && (
          <ReceiptDisclosure
            label={t("skills.import.review.notes.label")}
            count={receipt.warnings.length}
          >
            <p className="text-sm text-muted-foreground">
              {t("skills.import.review.notes.intro")}
            </p>
            {/* Server-written and English-only: shown word for word. */}
            <ul className="list-disc space-y-1 pl-4 text-xs text-foreground">
              {receipt.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </ReceiptDisclosure>
        )}
      </div>

      <ConfirmDialog
        open={confirmingDiscard}
        onOpenChange={setConfirmingDiscard}
        title={t("skills.import.review.discardTitle")}
        description={
          // A first import is "created" at whatever number the slug is at:
          // one whose only draft was discarded is taken over at the next.
          receipt.status === "created"
            ? t("skills.import.review.discardBodyFirst")
            : publishedVersion !== null
              ? t("skills.import.review.discardBodyLater", {
                  version,
                  published: publishedVersion,
                })
              : t("skills.import.review.discardBodyLaterUnpublished", {
                  version,
                })
        }
        confirmLabel={t("skills.import.review.discard")}
        pending={discardDraft.isPending}
        onConfirm={discard}
      />
    </ImportStepLayout>
  );
}

function ReceiptDisclosure({
  label,
  count,
  needsAttention = false,
  initiallyOpen = false,
  children,
}: {
  label: string;
  count?: number;
  needsAttention?: boolean;
  initiallyOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const regionId = useId();

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={regionId}
        onClick={() => setOpen((current) => !current)}
        className="flex w-full items-center gap-2 rounded-sm py-2.5 text-left text-sm transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronRight
          aria-hidden
          className={cn(
            "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none",
            open && "rotate-90",
          )}
        />
        <span className="font-medium text-foreground">{label}</span>
        {count !== undefined && (
          <span
            className={cn(
              "rounded-full px-1.5 text-xs font-medium tabular-nums",
              needsAttention
                ? "bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200"
                : "bg-secondary text-secondary-foreground",
            )}
          >
            {count}
          </span>
        )}
      </button>
      {open && (
        <div
          id={regionId}
          className="space-y-2.5 pb-3 pl-6 motion-safe:animate-tree-reveal"
        >
          {children}
        </div>
      )}
    </div>
  );
}
