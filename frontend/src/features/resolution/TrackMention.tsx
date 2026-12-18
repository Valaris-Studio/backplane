// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Lamp, Prose, StatusLabel } from "@/components/signal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useResolutionDrafts, accessLost, type SelectionDraft } from "./drafts";
import { randomUUID } from "@/lib/random-uuid";
import { isApiError } from "@/lib/api-error";
import { useChangeWatch, useMentionSource, type MentionSource } from "./api";

const FIELD_CLASSES = "grid gap-[6px] text-small font-semibold text-ink-2";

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
      <section aria-live="polite" className="grid justify-items-start gap-3">
        <p className="text-body text-ink-2">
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
        <p role="status" className="text-[13px] leading-5">
          <StatusLabel kind="waiting">{t("resolution.stale")}</StatusLabel>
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
      className="grid max-w-2xl gap-4 border-b border-border pb-8"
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
      <div className="grid gap-1">
        <h2 className="font-display text-section font-semibold tracking-[-0.005em] text-foreground">
          {t("resolution.keep")}
        </h2>
        <p className="text-[13.5px] leading-5 text-ink-2 [overflow-wrap:anywhere]">
          {source.current_title}
        </p>
      </div>
      <Prose className="rounded-sm bg-paper px-4 py-3 shadow-[inset_0_0_0_1px_var(--color-paper-rule)]">
        <blockquote
          className="max-h-48 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere]"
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
      </Prose>
      <label className={FIELD_CLASSES}>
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
        <p role="status" className="text-body text-ink-2">
          {t("resolution.noMatch")}
        </p>
      )}
      {count > 1 && (
        <div className="grid gap-1.5">
          <label className={FIELD_CLASSES}>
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
            <p className="text-body text-ink-2 [overflow-wrap:anywhere]">
              {source.text.slice(
                Math.max(0, position - 25),
                position + selected.length + 25,
              )}
            </p>
          )}
        </div>
      )}
      <label className={FIELD_CLASSES}>
        {t("resolution.label")}
        <Input
          value={label}
          onChange={(e) => changeDraft({ label: e.target.value })}
          maxLength={200}
          placeholder={defaultLabel}
        />
      </label>
      <label className={FIELD_CLASSES}>
        {t("resolution.annotation")}
        <Textarea
          value={annotation}
          onChange={(e) => changeDraft({ annotation: e.target.value })}
          maxLength={2000}
        />
      </label>
      {change.isError && (
        <p role="alert" className="flex items-center gap-[8px] text-body text-failure">
          <Lamp kind="failure" />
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
