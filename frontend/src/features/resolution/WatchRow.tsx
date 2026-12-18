// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Lamp, Prose, Row, StatusLabel } from "@/components/signal";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { linkToRoute } from "@/features/notifications/utils/link-to-route";
import { isApiError } from "@/lib/api-error";
import { useResolutionDrafts, type EditDraft } from "./drafts";
import { useChangeWatch, type Watch, type WatchPatch } from "./api";

const FIELD_CLASSES = "grid gap-[6px] text-small font-semibold text-ink-2";
const SOURCE_LINK =
  "rounded-sm pointer-coarse:inline-flex pointer-coarse:min-h-[44px] pointer-coarse:items-center underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 ease-out hover:text-foreground hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export function WatchRow({ owner, watch }: { owner: string; watch: Watch }) {
  const { t } = useTranslation();
  const change = useChangeWatch(owner);
  const drafts = useResolutionDrafts();
  const [edit, setEdit] = useState<EditDraft | undefined>(() =>
    drafts.edits.get(watch.id),
  );
  const [deleting, setDeleting] = useState(false);
  function setEditor(next?: EditDraft) {
    if (next) drafts.edits.set(watch.id, next);
    else drafts.edits.delete(watch.id);
    setEdit(next);
  }
  function beginEdit() {
    change.reset();
    setEditor({
      workspace: watch.workspace,
      status: watch.status,
      initialLabel: watch.label,
      initialAnnotation: watch.annotation,
      label: watch.label,
      annotation: watch.annotation ?? "",
    });
  }
  const patch: WatchPatch = {};
  if (edit && edit.label.trim() !== edit.initialLabel) {
    patch.expected_label = edit.initialLabel;
    patch.label = edit.label.trim();
  }
  if (edit && (edit.annotation.trim() || null) !== edit.initialAnnotation) {
    patch.expected_annotation = edit.initialAnnotation;
    patch.annotation = edit.annotation.trim() || null;
  }
  const conflict =
    (isApiError(change.error) && change.error.status === 409) ||
    (patch.label !== undefined &&
      watch.label !== patch.expected_label &&
      watch.label !== patch.label) ||
    (patch.annotation !== undefined &&
      watch.annotation !== patch.expected_annotation &&
      watch.annotation !== patch.annotation);
  const destination = linkToRoute({
    kind: watch.source.entity_type,
    workspace_slug: watch.workspace,
    board_id: watch.source.board_id,
    card_id: watch.source.entity_id,
    note_id: watch.source.entity_id,
  });
  const named = (action: string) =>
    t("resolution.actionFor", { action, name: watch.label });
  return (
    <Row>
      <div className="grid min-w-0 gap-2 py-3.5">
        <div className="grid gap-[2px]">
          <h3 className="text-row font-semibold text-foreground [overflow-wrap:anywhere]">
            {watch.label}
          </h3>
          <p className="min-w-0 text-[12.5px] leading-[18px] text-ink-2 [overflow-wrap:anywhere]">
            <span>{watch.workspace}</span>
            <span aria-hidden="true"> · </span>
            {destination ? (
              <Link className={SOURCE_LINK} to={destination}>
                {watch.current_title}
              </Link>
            ) : (
              watch.current_title
            )}
          </p>
        </div>
        <Prose>
          <blockquote className="whitespace-pre-wrap [overflow-wrap:anywhere]">
            {watch.selection}
          </blockquote>
        </Prose>
        {watch.needs_review && (
          <p role="status" className="text-[13px] leading-5">
            <StatusLabel kind="waiting">{t("resolution.stale")}</StatusLabel>
          </p>
        )}
        {edit ? (
          <form
            className="grid max-w-xl gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (
                !conflict &&
                edit.label.trim() &&
                Object.keys(patch).length &&
                !change.isPending
              )
                change.mutate(
                  { method: "patch", id: watch.id, data: patch },
                  { onSuccess: () => setEditor() },
                );
            }}
          >
            <label className={FIELD_CLASSES}>
              {t("resolution.label")}
              <Input
                required
                maxLength={200}
                value={edit.label}
                onChange={(e) => setEditor({ ...edit, label: e.target.value })}
              />
            </label>
            <label className={FIELD_CLASSES}>
              {t("resolution.annotation")}
              <Textarea
                className="font-prose text-[17px] leading-[26px]"
                maxLength={2000}
                value={edit.annotation}
                onChange={(e) =>
                  setEditor({ ...edit, annotation: e.target.value })
                }
              />
            </label>
            {conflict && (
              <div role="alert" className="grid justify-items-start gap-[8px] text-body">
                <p className="flex items-center gap-2 text-failure">
                  <Lamp kind="failure" />
                  {t("resolution.editConflict")}
                </p>
                <Button
                  size="sm"
                  type="button"
                  variant="outline"
                  onClick={beginEdit}
                >
                  {t("resolution.reloadLatest")}
                </Button>
              </div>
            )}
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={
                  conflict ||
                  !edit.label.trim() ||
                  !Object.keys(patch).length ||
                  change.isPending
                }
              >
                {t("common.save")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  change.reset();
                  setEditor();
                }}
              >
                {t("common.cancel")}
              </Button>
            </div>
          </form>
        ) : (
          <>
            {watch.annotation && (
              <Prose className="text-ink-2">
                <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {watch.annotation}
                </p>
              </Prose>
            )}
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
              <div className="flex flex-wrap gap-1">
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={named(t("common.edit"))}
                  disabled={change.isPending}
                  onClick={beginEdit}
                >
                  {t("common.edit")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={named(
                    t(
                      watch.status === "active"
                        ? "resolution.close"
                        : "resolution.reopen",
                    ),
                  )}
                  disabled={change.isPending}
                  onClick={() =>
                    change.mutate({
                      method: "patch",
                      id: watch.id,
                      data: {
                        status: watch.status === "active" ? "closed" : "active",
                      },
                    })
                  }
                >
                  {t(
                    watch.status === "active"
                      ? "resolution.close"
                      : "resolution.reopen",
                  )}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={named(t("common.delete"))}
                  disabled={change.isPending}
                  onClick={() => setDeleting(true)}
                >
                  {t("common.delete")}
                </Button>
              </div>
            </div>
          </>
        )}
        <ConfirmDialog
          open={deleting}
          onOpenChange={setDeleting}
          title={t("resolution.deleteTitle")}
          description={watch.label}
          pending={change.isPending}
          confirmLabel={t("common.delete")}
          onConfirm={() =>
            change.mutate(
              { method: "delete", id: watch.id },
              { onSettled: () => setDeleting(false) },
            )
          }
        />
        {change.isError && !conflict && (
          <p role="alert" className="flex items-center gap-[8px] text-body text-failure">
            <Lamp kind="failure" />
            {t("resolution.saveFailed")}
          </p>
        )}
      </div>
    </Row>
  );
}
