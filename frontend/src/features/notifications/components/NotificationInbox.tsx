// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckCheck } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import { EmptyState } from "@/components/layout/EmptyState";
import { cn } from "@/lib/utils";
import {
  useMarkAllRead,
  useMarkRead,
  useNotificationInbox,
  useUnreadCount,
} from "../api/use-notifications";
import { NotificationItem } from "./NotificationItem";

interface NotificationInboxProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The current route's workspace slug; the inbox defaults to it. */
  currentSlug?: string;
}

type ScopeTab = "workspace" | "all";

const LOADING_ROWS = 6;

// Shaped like a notification row: a title line and the line of who and when under it.
function NotificationRowPlaceholder() {
  return (
    <div className="grid gap-[8px] border-b border-border px-[8px] py-[12px]">
      <Skeleton className="h-[14px] w-3/4" />
      <Skeleton className="h-[12px] w-1/2" />
    </div>
  );
}

export function NotificationInbox({
  open,
  onOpenChange,
  currentSlug,
}: NotificationInboxProps) {
  const { t } = useTranslation();
  const [scope, setScope] = useState<ScopeTab>("workspace");

  // "This workspace" passes the slug; "All workspaces" passes undefined (the
  // rollup). When there's no current workspace, only the rollup makes sense.
  const slug = scope === "workspace" ? currentSlug : undefined;
  const effectiveScope: ScopeTab = currentSlug ? scope : "all";

  const {
    data,
    isLoading,
    isError,
    isFetching,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useNotificationInbox(effectiveScope === "workspace" ? currentSlug : undefined);
  const unreadCount = useUnreadCount(slug).data ?? 0;
  const markRead = useMarkRead(slug);
  const markAllRead = useMarkAllRead(slug);

  const notifications = data?.pages.flat();
  const sentinelRef = useRef<HTMLDivElement>(null);

  const handleIntersect = useCallback(
    (entries: IntersectionObserverEntry[]) => {
      if (entries[0]?.isIntersecting && hasNextPage && !isFetchingNextPage) {
        fetchNextPage();
      }
    },
    [hasNextPage, isFetchingNextPage, fetchNextPage],
  );

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(handleIntersect, {
      rootMargin: "120px",
    });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [handleIntersect, open]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-[min(400px,calc(100vw-32px))] gap-[10px] p-0 shadow-float"
      >
        <SheetHeader className="gap-[10px] px-[16px] pt-[16px] text-left">
          {/* Inside SheetHeader, which the sheet keeps clear of its close: "Mark all read" is never under it. */}
          <div className="flex items-center justify-between gap-[8px]">
            <SheetTitle className="text-section">{t("notifications.title")}</SheetTitle>
            <Button
              variant="ghost"
              size="sm"
              className="gap-[6px] px-[8px] text-small text-ink-2"
              disabled={unreadCount === 0 || markAllRead.isPending}
              onClick={() => markAllRead.mutate()}
            >
              <CheckCheck aria-hidden className="size-[14px]" />
              {t("notifications.markAllRead")}
            </Button>
          </div>

          {currentSlug ? (
            <div
              role="tablist"
              aria-label={t("notifications.scopeAria")}
              className="inline-flex w-full gap-0.5"
            >
              <ScopeTabButton
                active={effectiveScope === "workspace"}
                onClick={() => setScope("workspace")}
              >
                {t("notifications.tabWorkspace")}
              </ScopeTabButton>
              <ScopeTabButton
                active={effectiveScope === "all"}
                onClick={() => setScope("all")}
              >
                {t("notifications.tabAll")}
              </ScopeTabButton>
            </div>
          ) : null}
        </SheetHeader>

        <Separator />

        <ScrollArea className="flex-1 px-2 pb-4">
          {isLoading ? (
            <SkeletonRegion label={t("notifications.loading")} className="px-[4px] pt-[4px]">
              {Array.from({ length: LOADING_ROWS }, (_, row) => (
                <NotificationRowPlaceholder key={row} />
              ))}
            </SkeletonRegion>
          ) : isError ? (
            <div className="px-[8px]">
              <EmptyState
                variant="error"
                title={t("notifications.loadFailedTitle")}
                description={t("notifications.loadFailedBody")}
                onRetry={() => void refetch()}
                retrying={isFetching}
              />
            </div>
          ) : !notifications?.length ? (
            <div className="px-[8px]">
              <EmptyState
                title={t("notifications.emptyTitle")}
                description={t("notifications.emptyBody")}
              />
            </div>
          ) : (
            <div className="px-1 pt-1">
              <ul role="list">
                {notifications.map((notification) => (
                  <NotificationItem
                    key={notification.id}
                    notification={notification}
                    slug={slug}
                    onMarkRead={(id) => markRead.mutate(id)}
                    onNavigate={() => onOpenChange(false)}
                  />
                ))}
              </ul>
              <div ref={sentinelRef} className="h-1" />
              {isFetchingNextPage ? (
                <SkeletonRegion label={t("notifications.loading")}>
                  <NotificationRowPlaceholder />
                </SkeletonRegion>
              ) : null}
            </div>
          )}
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}

function ScopeTabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "min-h-[36px] flex-1 rounded-[var(--radius-cap)] px-3 text-small pointer-coarse:min-h-[44px] transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        // Selection reads by weight and a 3:1 boundary, never by a tint alone.
        active
          ? "bg-surface-1 font-bold text-foreground shadow-[inset_0_0_0_1px_var(--color-control)]"
          : "font-medium text-ink-2 hover:bg-accent hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}
