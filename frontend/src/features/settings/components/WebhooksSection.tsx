// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { toast } from "sonner";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Ellipsis, Pause, Pencil, Play, Plus, Send, Trash2, Webhook as WebhookIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import {
  useDeleteWebhook,
  useTestWebhook,
  useUpdateWebhook,
  useWebhooks,
} from "@/features/settings/api/use-webhooks";
import { WebhookEditor } from "@/features/settings/components/WebhookEditor";
import { isApiError } from "@/lib/api-error";
import { formatDateTime } from "@/lib/format";
import type { Webhook } from "@/types/webhook";

function createdNoticeId(slug: string) {
  return `webhook-created:${slug}`;
}

export function WebhooksSection({ slug }: { slug: string }) {
  const { t } = useTranslation();
  const destinations = useWebhooks(slug);
  if (isApiError(destinations.error) && [401, 403, 404].includes(destinations.error.status)) {
    return (
      <Card id="webhooks" role="alert">
        <CardContent className="py-[var(--card-padding)] text-sm text-muted-foreground">
          {t("webhooks.accessLost")}
        </CardContent>
      </Card>
    );
  }
  return <WebhooksPanel slug={slug} destinations={destinations} />;
}

function WebhooksPanel({
  slug,
  destinations,
}: {
  slug: string;
  destinations: ReturnType<typeof useWebhooks>;
}) {
  const { t } = useTranslation();
  const [creating, setCreating] = useState(false);
  const add = (
    <Button
      size="sm"
      onClick={() => {
        toast.dismiss(createdNoticeId(slug));
        setCreating(true);
      }}
    >
      <Plus aria-hidden className="size-4" />
      {t("webhooks.add")}
    </Button>
  );

  return (
    <Card id="webhooks">
      <CardHeader className="flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-primary/10">
            <WebhookIcon aria-hidden className="size-5 text-primary" />
          </div>
          <div>
            <CardTitle role="heading" aria-level={2}>
              {t("webhooks.title")}
            </CardTitle>
            <CardDescription>{t("webhooks.subtitle")}</CardDescription>
          </div>
        </div>
        {!!destinations.data?.length && add}
      </CardHeader>
      <CardContent>
        {destinations.isLoading && (
          <div role="status">
            <span className="sr-only">{t("common.loading")}</span>
            <Skeleton className="h-16 w-full" />
          </div>
        )}
        {destinations.isError && (
          <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
            {t("webhooks.listError")}
            <Button
              size="sm"
              variant="outline"
              disabled={destinations.isFetching}
              onClick={() => void destinations.refetch()}
            >
              {t("webhooks.retry")}
            </Button>
          </div>
        )}
        {destinations.data?.length === 0 && !destinations.isError && (
          <div className="space-y-3 border-t border-border/60 pt-4">
            <p className="text-sm text-muted-foreground">{t("webhooks.empty")}</p>
            {add}
          </div>
        )}
        {!!destinations.data?.length && (
          <ul className="divide-y divide-border/60 border-t border-border/60">
            {destinations.data.map((webhook) => (
              <WebhookRow key={webhook.id} slug={slug} webhook={webhook} />
            ))}
          </ul>
        )}
      </CardContent>
      {creating && (
        <WebhookEditor
          slug={slug}
          onClose={() => setCreating(false)}
          onReviewSaved={() => {
            setCreating(false);
            void destinations.refetch();
          }}
          onSaved={() => {
            setCreating(false);
            toast.success(t("webhooks.created"), { id: createdNoticeId(slug) });
          }}
        />
      )}
    </Card>
  );
}

function destinationHost(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

function WebhookRow({ slug, webhook }: { slug: string; webhook: Webhook }) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<Webhook | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const update = useUpdateWebhook(slug);
  const remove = useDeleteWebhook(slug);
  const test = useTestWebhook(slug);
  const host = destinationHost(webhook.url);
  const format = t(`webhooks.formats.${webhook.payload_format}`);
  const name = webhook.name || host || format;
  const pending = update.isPending || remove.isPending || test.isPending;
  const testedCurrentRevision =
    test.variables?.id === webhook.id && test.variables.updated_at === webhook.updated_at;
  const testingCurrentRevision = testedCurrentRevision && test.isPending;
  const delivery = testedCurrentRevision ? test.data : undefined;
  const message = delivery?.delivered
    ? "webhooks.testAccepted"
    : delivery?.status_code
      ? "webhooks.testRejected"
      : "webhooks.testUnreachable";
  return (
    <li className="space-y-2 py-3 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold wrap-anywhere">{name}</h3>
            <Badge size="sm" variant={webhook.is_active ? "success" : "outline"}>
              {t(webhook.is_active ? "webhooks.active" : "webhooks.paused")}
            </Badge>
          </div>
          <div className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
            <span>{format}</span>
            {host && host !== name && <span className="wrap-anywhere">{host}</span>}
            <span>{t("webhooks.eventCount", { count: webhook.events.length })}</span>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            aria-label={t(testingCurrentRevision ? "webhooks.testingDestination" : "webhooks.testDestination", { name })}
            onClick={() => test.mutate({ id: webhook.id, updated_at: webhook.updated_at })}
          >
            <Send aria-hidden className="size-3.5" />
            {t(testingCurrentRevision ? "webhooks.testing" : "webhooks.test")}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger
              disabled={pending}
              aria-label={t("webhooks.actions", { name })}
              className="flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-ring disabled:opacity-50"
            >
              <Ellipsis aria-hidden className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onClick={() => {
                  toast.dismiss(createdNoticeId(slug));
                  setEditing(webhook);
                }}
              >
                <Pencil aria-hidden className="size-4" />
                {t("common.edit")}
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => update.mutate({ id: webhook.id, data: { is_active: !webhook.is_active } })}
              >
                {webhook.is_active ? (
                  <Pause aria-hidden className="size-4" />
                ) : (
                  <Play aria-hidden className="size-4" />
                )}
                {t(webhook.is_active ? "webhooks.pause" : "webhooks.resume")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-[color:var(--color-error-ink)]"
                onClick={() => {
                  remove.reset();
                  setConfirmDelete(true);
                }}
              >
                <Trash2 aria-hidden className="size-4" />
                {t("common.delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
        <span>
          {webhook.last_delivered_at
            ? t("webhooks.lastDelivered", { date: formatDateTime(webhook.last_delivered_at) })
            : t("webhooks.noDelivery")}
        </span>
        {webhook.failure_count > 0 && (
          <span className="text-[color:var(--color-warning-foreground)]">
            {t("webhooks.failures", { count: webhook.failure_count })}
          </span>
        )}
      </p>
      {delivery && (
        <p
          role={delivery.delivered ? "status" : "alert"}
          className={
            delivery.delivered
              ? "text-sm text-[color:var(--color-success-foreground)]"
              : "text-sm text-[color:var(--color-error-ink)]"
          }
        >
          {t(message, { code: delivery.status_code })}
        </p>
      )}
      {testedCurrentRevision && test.isError && (
        <p role="alert" className="text-sm text-[color:var(--color-error-ink)]">
          {t("webhooks.testError")}
        </p>
      )}
      {update.isError && (
        <p role="alert" className="text-sm text-[color:var(--color-error-ink)]">
          {t("webhooks.stateError")}
        </p>
      )}
      {editing && (
        <WebhookEditor
          slug={slug}
          webhook={editing}
          currentHost={destinationHost(editing.url)}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            test.reset();
            update.reset();
          }}
        />
      )}
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={(open) => {
          if (!remove.isPending) setConfirmDelete(open);
        }}
        title={t("webhooks.deleteTitle", { name })}
        description={t(remove.isError ? "webhooks.deleteError" : "webhooks.deleteHint")}
        confirmLabel={t("common.delete")}
        pending={remove.isPending}
        onConfirm={() => remove.mutate(webhook.id, { onSuccess: () => setConfirmDelete(false) })}
      />
    </li>
  );
}
