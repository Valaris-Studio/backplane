// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EditorSheet } from "@/components/ui/editor-sheet";
import { UnsavedChangesPrompt } from "@/components/ui/unsaved-changes-prompt";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";
import { Input } from "@/components/ui/input";
import { useCreateWebhook, useUpdateWebhook } from "@/features/settings/api/use-webhooks";
import { WebhookEventPicker } from "@/features/settings/components/WebhookEventPicker";
import { isApiError } from "@/lib/api-error";
import { randomUUID } from "@/lib/random-uuid";
import type { Webhook, WebhookPayloadFormat, WebhookUpdate } from "@/types/webhook";

const guides = {
  slack: "https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/",
  teams:
    "https://learn.microsoft.com/en-us/microsoftteams/platform/webhooks-and-connectors/how-to/add-incoming-webhook",
};
const formats: WebhookPayloadFormat[] = ["generic", "slack", "teams"];

interface EditorProps {
  slug: string;
  webhook?: Webhook;
  currentHost?: string;
  onClose: () => void;
  onSaved: () => void;
  onReviewSaved?: () => void;
}

export function WebhookEditor({ slug, webhook, currentHost, onClose, onSaved, onReviewSaved }: EditorProps) {
  const { t } = useTranslation();
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const urlInput = useRef<HTMLInputElement>(null);
  const [creationId] = useState(randomUUID);
  const [format, setFormat] = useState<WebhookPayloadFormat>(webhook?.payload_format ?? "generic");
  const [name, setName] = useState(webhook?.name ?? "");
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState("");
  const [events, setEvents] = useState<string[]>(webhook?.events ?? []);
  const [error, setError] = useState<{ key: string; field?: "url" } | null>(null);
  const create = useCreateWebhook(slug);
  const update = useUpdateWebhook(slug);
  const pending = create.isPending || update.isPending;
  const urlInvalid = error?.field === "url";
  const urlDescription =
    [urlInvalid && `${formId}-url-error`, webhook && `${formId}-url-help`].filter(Boolean).join(" ") ||
    undefined;

  useEffect(() => {
    if (error?.field === "url" && !pending) urlInput.current?.focus();
  }, [error, pending]);

  const secretRequired = format === "generic" && webhook?.payload_format !== "generic";
  const changes: WebhookUpdate = {};
  if (webhook && name.trim() !== (webhook.name ?? "")) changes.name = name.trim() || null;
  if (url.trim()) changes.url = url.trim();
  if (format === "generic" && secret.length) changes.secret = secret;
  if (webhook && format !== webhook.payload_format) changes.payload_format = format;
  if (
    webhook &&
    (events.length !== webhook.events.length || events.some((event) => !webhook.events.includes(event)))
  )
    changes.events = events;

  const isDirty = webhook
    ? Object.keys(changes).length > 0
    : Boolean(name || url || secret || events.length || format !== "generic");
  const guard = useUnsavedChangesGuard({
    isDirty,
    canSave:
      !pending && events.length > 0 && Boolean(webhook || url.trim()) && Boolean(!secretRequired || secret),
    onSave: () => form.current?.requestSubmit(),
    onClose,
  });

  async function save(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (!events.length) {
      setError({ key: "webhooks.noEvents" });
      return;
    }
    setError(null);
    try {
      if (!webhook || url.trim()) {
        const destination = new URL(url.trim());
        if (!["http:", "https:"].includes(destination.protocol) || !destination.host) throw new TypeError();
      }
    } catch {
      setError({ key: "webhooks.invalidUrl", field: "url" });
      return;
    }
    try {
      if (webhook) {
        await update.mutateAsync({ id: webhook.id, data: changes });
      } else {
        await create.mutateAsync({
          id: creationId,
          ...(name.trim() ? { name: name.trim() } : {}),
          url: url.trim(),
          events,
          payload_format: format,
          ...(format === "generic" ? { secret } : {}),
        });
      }
      onSaved();
    } catch (cause) {
      const code = isApiError(cause) ? cause.errorCode : null;
      if (code === "webhook_create_conflict") setError({ key: "webhooks.createConflict" });
      else if (code === "invalid_webhook_url") setError({ key: "webhooks.invalidUrl", field: "url" });
      else setError({ key: "webhooks.saveError" });
    }
  }

  return (
    <EditorSheet
      open
      onOpenChange={(open) => {
        if (!pending) guard.handleOpenChange(open);
      }}
      title={t(webhook ? "webhooks.editTitle" : "webhooks.add")}
      footer={
        <div className="space-y-3">
          {error && !urlInvalid && (
            <p role="alert" className="text-body text-failure">
              {t(error.key)}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={pending} onClick={guard.requestClose}>
              {t("common.cancel")}
            </Button>
            {error?.key === "webhooks.createConflict" && onReviewSaved ? (
              <Button onClick={onReviewSaved}>{t("webhooks.reviewSaved")}</Button>
            ) : (
              <Button type="submit" form={formId} disabled={pending || (!!webhook && !isDirty)}>
                {t(pending ? "common.saving" : webhook ? "webhooks.save" : "webhooks.create")}
              </Button>
            )}
          </div>
        </div>
      }
    >
      <UnsavedChangesPrompt
        open={guard.guardOpen}
        canSave={guard.canSave}
        onSave={guard.saveAndClose}
        onDiscard={guard.closeAnyway}
        onKeepEditing={guard.dismissGuard}
      />
      <form ref={form} id={formId} onSubmit={save}>
        <fieldset disabled={pending} className="min-w-0 space-y-5">
          <fieldset className="space-y-2">
            <legend className="text-body font-semibold">{t("webhooks.destinationType")}</legend>
            <div className="grid grid-cols-3 gap-1">
              {formats.map((value) => (
                <label key={value} className="cursor-pointer">
                  <input
                    type="radio"
                    name={`${formId}-format`}
                    value={value}
                    className="peer sr-only"
                    checked={format === value}
                    onChange={() => {
                      setFormat(value);
                      setError(null);
                    }}
                  />
                  <span className="flex min-h-[44px] items-center justify-center rounded-sm border border-transparent px-1 py-1.5 text-center text-body font-medium text-ink-2 transition-colors duration-150 ease-out hover:text-foreground peer-checked:border-control peer-checked:bg-surface-2 peer-checked:font-bold peer-checked:text-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring sm:min-h-[36px]">
                    {t(`webhooks.formats.${value}`)}
                  </span>
                </label>
              ))}
            </div>
            <p className="text-body text-muted-foreground">
              {t(`webhooks.guidance.${format}`)}{" "}
              {format !== "generic" && (
                <a
                  href={guides[format]}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-foreground underline decoration-control decoration-1 underline-offset-4 hover:decoration-foreground"
                >
                  {t("webhooks.setupGuide")}
                  <ExternalLink aria-hidden className="size-3" />
                </a>
              )}
            </p>
          </fieldset>
          <div className="space-y-1.5">
            <label htmlFor={`${formId}-name`} className="text-body font-medium">
              {t("webhooks.name")}
            </label>
            <Input
              id={`${formId}-name`}
              value={name}
              maxLength={255}
              onChange={(event) => setName(event.target.value)}
              placeholder={t("webhooks.nameExample")}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`${formId}-url`} className="text-body font-medium">
              {t("webhooks.url")}
            </label>
            <Input
              id={`${formId}-url`}
              ref={urlInput}
              className="aria-invalid:border-failure"
              type="password"
              inputMode="url"
              autoCapitalize="none"
              autoComplete="new-password"
              spellCheck={false}
              maxLength={2048}
              required={!webhook}
              value={url}
              onChange={(event) => {
                setUrl(event.target.value);
                if (urlInvalid) setError(null);
              }}
              aria-invalid={urlInvalid || undefined}
              aria-describedby={urlDescription}
            />
            {urlInvalid && (
              <p id={`${formId}-url-error`} className="text-small text-failure">
                {t(error.key)}
              </p>
            )}
            {webhook && (
              <p id={`${formId}-url-help`} className="text-xs text-muted-foreground wrap-anywhere">
                {t("webhooks.keepUrl", { host: currentHost })}
              </p>
            )}
          </div>
          {format === "generic" && (
            <div className="space-y-1.5">
              <label htmlFor={`${formId}-secret`} className="text-body font-medium">
                {t("webhooks.secret")}
              </label>
              <Input
                id={`${formId}-secret`}
                type="password"
                autoComplete="new-password"
                spellCheck={false}
                maxLength={255}
                required={secretRequired}
                value={secret}
                onChange={(event) => setSecret(event.target.value)}
                aria-describedby={`${formId}-secret-help`}
              />
              <p id={`${formId}-secret-help`} className="text-xs text-muted-foreground">
                {t(secretRequired ? "webhooks.secretHint" : "webhooks.keepSecret")}
              </p>
            </div>
          )}
          <WebhookEventPicker
            existing={webhook?.events}
            slug={slug}
            selected={events}
            onChange={(next) => {
              setEvents(next);
              setError(null);
            }}
          />
        </fieldset>
      </form>
    </EditorSheet>
  );
}
