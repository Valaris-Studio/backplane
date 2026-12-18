// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { toast } from "sonner";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Ellipsis, Pause, Pencil, Play, Plus, Send, Trash2 } from "lucide-react";
import { Lamp, Row, RowList, StatusLabel } from "@/components/signal";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/layout/EmptyState";
import {
  useDeleteWebhook,
  useTestWebhook,
  useUpdateWebhook,
  useWebhooks,
} from "@/features/settings/api/use-webhooks";
import { SettingsSection } from "@/features/settings/components/SettingsSection";
import { WebhookEditor } from "@/features/settings/components/WebhookEditor";
import { isApiError } from "@/lib/api-error";
import { formatExactDateTime, formatWhen } from "@/lib/format";
import type { Webhook } from "@/types/webhook";

function createdNoticeId(slug: string) {
  return `webhook-created:${slug}`;
}

export function WebhooksSection({ slug }: { slug: string }) {
  const { t } = useTranslation();
  const destinations = useWebhooks(slug);
  if (isApiError(destinations.error) && [401, 403, 404].includes(destinations.error.status)) {
    return (
      <div id="webhooks">
        <EmptyState title={t("webhooks.accessLostTitle")} description={t("webhooks.accessLost")} className="py-4" />
      </div>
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
      variant="outline"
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
    <SettingsSection
      id="webhooks"
      title={t("webhooks.title")}
      description={t("webhooks.subtitle")}
      actions={destinations.data?.length ? add : null}
    >
      {destinations.isLoading && (
        <SkeletonRegion label={t("webhooks.loading")} className="border-t border-border">
          <div className="flex items-center gap-3 border-b border-border py-3.5">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-4 w-24" />
          </div>
        </SkeletonRegion>
      )}
      {destinations.isError && (
        <EmptyState
          variant="error"
          headingLevel={3}
          title={t("webhooks.listError")}
          description={t("webhooks.listErrorHint")}
          onRetry={() => void destinations.refetch()}
          retrying={destinations.isFetching}
          className="py-4"
        />
      )}
      {destinations.data?.length === 0 && !destinations.isError && (
        <EmptyState
          headingLevel={3}
          title={t("webhooks.emptyTitle")}
          description={t("webhooks.empty")}
          action={add}
          className="py-4"
        />
      )}
      {!!destinations.data?.length && (
        <RowList role="list" className="border-t border-border">
          {destinations.data.map((webhook) => (
            <WebhookRow key={webhook.id} slug={slug} webhook={webhook} />
          ))}
        </RowList>
      )}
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
    </SettingsSection>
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
    <Row className="py-3.5">
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h3 className="text-row font-semibold wrap-anywhere text-foreground">{name}</h3>
              <StatusLabel kind={webhook.is_active ? "done" : "idle"} className="text-small">
                {t(webhook.is_active ? "webhooks.active" : "webhooks.paused")}
              </StatusLabel>
            </div>
            <p className="flex flex-wrap gap-x-2 text-small text-ink-2">
              <span>{format}</span>
              {host && host !== name && (
                <>
                  <span aria-hidden className="text-muted-foreground">·</span>
                  <span className="font-data text-figure wrap-anywhere">{host}</span>
                </>
              )}
              <span aria-hidden className="text-muted-foreground">·</span>
              <span>{t("webhooks.eventCount", { count: webhook.events.length })}</span>
            </p>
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
                className="flex size-[44px] items-center justify-center rounded-sm text-ink-2 transition-colors duration-150 ease-out hover:bg-surface-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50 sm:size-[36px]"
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
                  className="text-failure"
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
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-muted-foreground">
          {webhook.last_delivered_at ? (
            <span title={formatExactDateTime(webhook.last_delivered_at)}>
              {t("webhooks.lastDelivered", { date: formatWhen(webhook.last_delivered_at) })}
              <span className="sr-only"> ({formatExactDateTime(webhook.last_delivered_at)})</span>
            </span>
          ) : (
            <span>{t("webhooks.noDelivery")}</span>
          )}
          {webhook.failure_count > 0 && (
            <StatusLabel kind="failure">{t("webhooks.failures", { count: webhook.failure_count })}</StatusLabel>
          )}
        </p>
        {delivery && (
          <p
            role={delivery.delivered ? "status" : "alert"}
            className={
              delivery.delivered
                ? "flex items-start gap-2 text-body text-live"
                : "flex items-start gap-2 text-body text-failure"
            }
          >
            <Lamp kind={delivery.delivered ? "done" : "failure"} className="mt-[0.3em] text-current" />
            <span>{t(message, { code: delivery.status_code })}</span>
          </p>
        )}
        {testedCurrentRevision && test.isError && (
          <p role="alert" className="flex items-start gap-2 text-body text-failure">
            <Lamp kind="failure" className="mt-[0.3em]" />
            <span>{t("webhooks.testError")}</span>
          </p>
        )}
        {update.isError && (
          <p role="alert" className="flex items-start gap-2 text-body text-failure">
            <Lamp kind="failure" className="mt-[0.3em]" />
            <span>{t("webhooks.stateError")}</span>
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
      </div>
    </Row>
  );
}
