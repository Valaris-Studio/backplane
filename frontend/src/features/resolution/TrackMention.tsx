// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useResolutionDrafts, accessLost, type SelectionDraft } from "./drafts";
import { randomUUID } from "@/lib/random-uuid";
import { isApiError } from "@/lib/api-error";
import { useChangeWatch, useMentionSource, type MentionSource } from "./api";

export function TrackMention({
  owner,
  delivery,
  visibleWorkspaces,
  finish,
}: {
  owner: string;
  delivery: string;
  visibleWorkspaces: Set<string>;
  finish: () => void;
}) {
  const { t } = useTranslation();
  const source = useMentionSource(owner, delivery);
  const drafts = useResolutionDrafts();
  const revision = source.data?.source_revision;
  useEffect(() => {
    if (drafts.selection?.delivery === delivery && accessLost(source.error))
      drafts.selection = undefined;
  }, [delivery, drafts, source.error]);
  const [openedRevision, setOpenedRevision] = useState<string>();
  useEffect(() => {
    if (revision) setOpenedRevision((first) => first ?? revision);
  }, [revision]);
  if (!source.isSuccess || !visibleWorkspaces.has(source.data.workspace))
    return (
      <section aria-live="polite" className="space-y-3">
        <p>
          {t(
            source.isPending
              ? "common.loading"
              : "resolution.sourceUnavailable",
          )}
        </p>
        <Button
          variant="ghost"
          onClick={() => {
            drafts.selection = undefined;
            finish();
          }}
        >
          {t("common.cancel")}
        </Button>
      </section>
    );
  return (
    <>
      {openedRevision && revision !== openedRevision && (
        <p role="status" className="text-sm font-medium">
          {t("resolution.stale")}
        </p>
      )}
      <TrackForm
        key={source.data.source_revision}
        owner={owner}
        source={source.data}
        finish={finish}
      />
    </>
  );
}

function TrackForm({
  owner,
  source,
  finish,
}: {
  owner: string;
  source: MentionSource;
  finish: () => void;
}) {
  const { t } = useTranslation();
  const change = useChangeWatch(owner);
  const drafts = useResolutionDrafts();
  const [draft, setDraft] = useState<SelectionDraft>(() => {
    const prior = drafts.selection;
    if (
      prior?.delivery === source.notification_id &&
      prior.revision === source.source_revision
    )
      return prior;
    return {
      delivery: source.notification_id,
      revision: source.source_revision,
      workspace: source.workspace,
      ask: "",
      label: "",
      annotation: "",
      occurrence: "",
    };
  });
  const { ask, label, annotation, occurrence } = draft;
  function changeDraft(fields: Partial<SelectionDraft>) {
    const next = { ...draft, ...fields };
    drafts.selection = next;
    setDraft(next);
  }
  function dismiss() {
    drafts.selection = undefined;
    finish();
  }
  const selected = ask.trim();
  const { count, position } = useMemo(() => {
    let count = 0,
      position = -1;
    if (selected) {
      for (
        let pos = source.text.indexOf(selected);
        pos >= 0;
        pos = source.text.indexOf(selected, pos + selected.length)
      ) {
        count++;
        if (count === Number(occurrence)) position = pos;
      }
    }
    return { count, position };
  }, [source.text, selected, occurrence]);
  function select(text: string) {
    changeDraft({ ask: text, occurrence: "" });
  }
  const defaultLabel = Array.from(selected).slice(0, 200).join("");
  const valid =
    selected &&
    count > 0 &&
    (count === 1 || position >= 0) &&
    Array.from(selected).length <= 500;
  return (
    <form
      className="max-w-2xl space-y-4 rounded-xl border border-border bg-card p-4 sm:p-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid || change.isPending) return;
        const payload = {
          notification_id: source.notification_id,
          source_revision: source.source_revision,
          selection: selected,
          occurrence: count === 1 ? 0 : Number(occurrence) - 1,
          label: label.trim() || defaultLabel,
          annotation: annotation.trim() || null,
        };
        const signature = JSON.stringify(payload);
        const receipt =
          draft.receipt?.payload === signature
            ? draft.receipt
            : { payload: signature, id: randomUUID() };
        changeDraft({ receipt });
        change.mutate(
          {
            method: "post",
            data: { ...payload, client_request_id: receipt.id },
          },
          { onSuccess: dismiss },
        );
      }}
    >
      <div>
        <h2 className="text-lg font-semibold">{t("resolution.keep")}</h2>
        <p className="text-sm text-muted-foreground">{source.current_title}</p>
      </div>
      <blockquote
        className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 text-sm"
        onMouseUp={(event) => {
          const selection = window.getSelection();
          if (
            selection &&
            !selection.isCollapsed &&
            event.currentTarget.contains(selection.anchorNode) &&
            event.currentTarget.contains(selection.focusNode)
          ) {
            select(selection.toString());
          }
        }}
      >
        {source.text}
      </blockquote>
      <label className="block space-y-1 text-sm font-medium">
        {t("resolution.ask")}
        <Textarea
          value={ask}
          onChange={(e) => select(e.target.value)}
          maxLength={500}
          required
          placeholder={t("resolution.selectHint")}
        />
      </label>
      {selected && count === 0 && (
        <p role="status" className="text-sm">
          {t("resolution.noMatch")}
        </p>
      )}
      {count > 1 && (
        <div className="space-y-1">
          <label className="block text-sm font-medium">
            {t("resolution.occurrence", { count })}
            <Input
              type="number"
              required
              min={1}
              max={count}
              step={1}
              value={occurrence}
              onChange={(event) =>
                changeDraft({ occurrence: event.target.value })
              }
            />
          </label>
          {position >= 0 && (
            <p className="break-words text-sm text-muted-foreground">
              {source.text.slice(
                Math.max(0, position - 25),
                position + selected.length + 25,
              )}
            </p>
          )}
        </div>
      )}
      <label className="block space-y-1 text-sm font-medium">
        {t("resolution.label")}
        <Input
          value={label}
          onChange={(e) => changeDraft({ label: e.target.value })}
          maxLength={200}
          placeholder={defaultLabel}
        />
      </label>
      <label className="block space-y-1 text-sm font-medium">
        {t("resolution.annotation")}
        <Textarea
          value={annotation}
          onChange={(e) => changeDraft({ annotation: e.target.value })}
          maxLength={2000}
        />
      </label>
      {change.isError && (
        <p role="alert">
          {t(
            isApiError(change.error) && change.error.status === 409
              ? "resolution.stale"
              : "resolution.saveFailed",
          )}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!valid || change.isPending}>
          {t("resolution.savePrivately")}
        </Button>
        <Button type="button" variant="ghost" onClick={dismiss}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}
