// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link2, Mail, MessageSquare, Phone, Plus } from "lucide-react";
import { ChannelEditor } from "./ChannelEditor";
import { CreateChannelDialog } from "./CreateChannelDialog";
import { useChannels } from "../api/use-channels";
import { EmptyState } from "@/components/layout/EmptyState";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import type { Channel, ChannelType } from "@/types/channel";

const channelIcons: Record<ChannelType, typeof Mail> = {
  email: Mail,
  slack: MessageSquare,
  whatsapp: MessageSquare,
  phone: Phone,
  website: Link2,
  other: MessageSquare,
};

interface ChannelListProps {
  slug: string;
}

export function ChannelList({ slug }: ChannelListProps) {
  const { t } = useTranslation();
  const { data: channels, isLoading, isError: channelsFailed, isFetching: channelsFetching, refetch: refetchChannels } = useChannels(slug);
  const [selectedChannel, setSelectedChannel] = useState<Channel | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  if (isLoading) {
    return (
      <SkeletonRegion label={t("channels.loadingList")} className="space-y-[var(--page-section-gap)]">
        <Skeleton className="h-[44px]" />
        <div className="border-y border-border">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="flex min-h-[44px] items-center gap-3 border-b border-border px-2 last:border-b-0">
              <Skeleton className="size-4" />
              <Skeleton className="h-4 w-[min(16rem,50%)]" />
            </div>
          ))}
        </div>
      </SkeletonRegion>
    );
  }

  return (
    <div className="space-y-[var(--page-section-gap)]">
      <PageHeader
        title={t("channels.title")}
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            {t("channels.newChannel")}
          </Button>
        }
      />

      {channelsFailed && !channels ? (
        <EmptyState
          variant="error"
          title={t("channels.listLoadFailedTitle")}
          description={t("channels.listLoadFailed")}
          onRetry={() => void refetchChannels()}
          retrying={channelsFetching}
        />
      ) : !channels?.length ? (
        <EmptyState
          title={t("channels.empty")}
          description={t("channels.emptyDescription")}
          // The header's New channel is the page's one primary; this is the same action, quieter.
          action={
            <Button variant="outline" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              {t("channels.newChannel")}
            </Button>
          }
        />
      ) : (
        <ul role="list" aria-label={t("channels.title")} className="border-y border-border">
          {channels.map((channel) => {
            const Icon = channelIcons[channel.channel_type];

            return (
              <li key={channel.id} className="border-b border-border last:border-b-0">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedChannel(channel);
                    setEditorOpen(true);
                  }}
                  className="grid min-h-[44px] w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 px-2 py-2.5 text-left transition-colors duration-150 ease-out hover:bg-surface-1 focus-visible:bg-surface-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:grid-cols-[auto_minmax(0,16rem)_minmax(0,1fr)_6rem]"
                >
                  <Icon aria-hidden="true" className="size-4 text-ink-2" />
                  <span className="grid min-w-0 gap-0.5">
                    <span className="truncate text-row font-semibold text-foreground">
                      {channel.name}
                    </span>
                    <span className="truncate text-[13px] leading-5 text-ink-2">{channel.contact_value}</span>
                  </span>
                  <span className="col-start-2 line-clamp-2 text-[13px] leading-5 text-ink-2 sm:col-start-auto">
                    {channel.description}
                  </span>
                  <span className="col-start-2 text-[13px] text-ink-2 sm:col-start-auto sm:text-right">
                    {t(`channels.types.${channel.channel_type}`, { defaultValue: channel.channel_type })}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <CreateChannelDialog
        slug={slug}
        open={createOpen}
        onOpenChange={setCreateOpen}
      />

      {selectedChannel ? (
        <ChannelEditor
          channel={selectedChannel}
          slug={slug}
          open={editorOpen}
          onOpenChange={setEditorOpen}
        />
      ) : null}
    </div>
  );
}
