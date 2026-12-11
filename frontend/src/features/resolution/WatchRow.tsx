// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { linkToRoute } from "@/features/notifications/utils/link-to-route";
import { isApiError } from "@/lib/api-error";
import { useResolutionDrafts, type EditDraft } from "./drafts";
import { useChangeWatch, type Watch, type WatchPatch } from "./api";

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
  return (
    <li className="space-y-2 py-4">
      <p className="break-words text-xs text-muted-foreground">
        {watch.workspace} ·{" "}
        {destination ? (
          <Link
            className="text-primary underline-offset-4 hover:underline"
            to={destination}
          >
            {watch.current_title}
          </Link>
        ) : (
          watch.current_title
        )}
      </p>
      <h3 className="break-words font-semibold">{watch.label}</h3>
      <blockquote className="whitespace-pre-wrap break-words text-sm text-muted-foreground">
        {watch.selection}
      </blockquote>
      {watch.needs_review && (
        <p role="status" className="text-sm font-medium">
          {t("resolution.stale")}
        </p>
      )}
      {edit ? (
        <form
          className="max-w-xl space-y-3"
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
          <label className="block text-sm">
            {t("resolution.label")}
            <Input
              required
              maxLength={200}
              value={edit.label}
              onChange={(e) => setEditor({ ...edit, label: e.target.value })}
            />
          </label>
          <label className="block text-sm">
            {t("resolution.annotation")}
            <Textarea
              maxLength={2000}
              value={edit.annotation}
              onChange={(e) =>
                setEditor({ ...edit, annotation: e.target.value })
              }
            />
          </label>
          {conflict && (
            <div role="alert" className="space-y-1 text-sm">
              <p>{t("resolution.editConflict")}</p>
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
            <p className="whitespace-pre-wrap break-words text-sm">
              {watch.annotation}
            </p>
          )}
          <div className="flex flex-wrap gap-1">
            <Button
              size="sm"
              variant="outline"
              disabled={change.isPending}
              onClick={beginEdit}
            >
              {t("common.edit")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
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
              disabled={change.isPending}
              onClick={() => setDeleting(true)}
            >
              {t("common.delete")}
            </Button>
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
        <p role="alert">{t("resolution.saveFailed")}</p>
      )}
    </li>
  );
}
