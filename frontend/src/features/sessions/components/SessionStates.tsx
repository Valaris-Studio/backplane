// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Ref } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Laptop, RotateCw } from "lucide-react";
import { EmptyState } from "@/components/layout/EmptyState";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { isApiError } from "@/lib/api-error";
import { useCompanionDevices } from "../api/use-linked-sessions";
import { GetCompanion } from "./GetCompanion";

export function SessionListSkeleton({ rows = 6 }: { rows?: number }) {
  const { t } = useTranslation();
  return (
    <SkeletonRegion label={t("sessions.loading")}>
      <div data-testid="sessions-skeleton" aria-hidden className="overflow-hidden">
        <div className="h-[28px] border-b border-rule-strong" />
        {Array.from({ length: rows }, (_, index) => (
          <div
            key={index}
            className="grid grid-cols-[27px_minmax(0,1fr)_84px] items-center gap-[12px] border-b border-border py-[10px] sm:grid-cols-[27px_minmax(0,1fr)_minmax(0,196px)_70px_70px_84px]"
          >
            <Skeleton className="size-[27px]" />
            <div className="grid gap-[6px]">
              <Skeleton className="h-[14px] w-3/5" />
              <Skeleton className="h-[12px] w-2/5" />
            </div>
            <Skeleton className="hidden h-[18px] w-4/5 sm:block" />
            <Skeleton className="hidden h-[12px] w-[36px] justify-self-end sm:block" />
            <Skeleton className="hidden h-[12px] w-[36px] justify-self-end sm:block" />
            <Skeleton className="h-[12px] w-[44px] justify-self-end" />
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}

// Two lines shaped like the text that is coming, in a region that says what is loading.
export function LinePlaceholders({ label }: { label: string }) {
  return (
    <SkeletonRegion label={label} className="grid gap-[8px] py-[8px]">
      <Skeleton className="h-[14px] w-3/4" />
      <Skeleton className="h-[14px] w-1/2" />
    </SkeletonRegion>
  );
}

// Nothing captured yet: the same state on a workspace's sessions page and on the global one.
// Whether a computer is already paired decides what is left to do: get Companion, or point it at
// a folder and run an agent. Devices live under a workspace, so only a workspace page links them.
export function FirstRunState() {
  const { t } = useTranslation();
  const { slug } = useParams();
  const devices = useCompanionDevices(true);
  // An unanswered device list falls back to the install path, which is still
  // right for anyone who has not paired, and harmless for anyone who has.
  const paired = devices.isSuccess && devices.data.some((device) => !device.revoked_at);
  const devicesLink = slug ? (
    <Link to={`/${slug}/sessions/devices`} className={buttonVariants()}>
      <Laptop aria-hidden />
      {t("sessions.awaitingFirst.openDevices")}
    </Link>
  ) : undefined;
  // One EmptyState throughout, so its heading (true either way) shows at once and stays the same
  // node; only the sentence and the action wait for the device list.
  return (
    <EmptyState
      title={t("sessions.discovery.empty")}
      description={t(
        devices.isPending
          ? "sessions.firstRun.description"
          : paired
            ? "sessions.awaitingFirst.sentence"
            : "sessions.firstRun.sentence",
      )}
      action={devices.isPending ? undefined : paired ? devicesLink : <GetCompanion />}
    />
  );
}

interface LoadErrorStateProps {
  error: unknown;
  title: string;
  description: string;
  onRetry: () => void;
  retrying?: boolean;
  retryRef?: Ref<HTMLButtonElement>;
}

export function LoadErrorState({ error, title, description, onRetry, retrying, retryRef }: LoadErrorStateProps) {
  const { t } = useTranslation();
  // A forbidden response also covers revoked membership; it does not identify the credential used.
  const accessDenied = isApiError(error) && error.status === 403;
  return (
    <EmptyState
      variant={accessDenied ? "empty" : "error"}
      title={title}
      description={accessDenied ? t("sessions.loadError.accessDenied") : description}
      action={
        // Keep the busy action focusable; native disabling strands keyboard focus on the page body.
        <Button ref={retryRef} variant="outline" className="aria-disabled:opacity-45"
          aria-disabled={retrying || undefined} aria-busy={retrying || undefined}
          onClick={() => { if (!retrying) onRetry(); }}>
          <RotateCw aria-hidden className={retrying ? "motion-safe:animate-spin" : undefined} />
          {t("sessions.loadError.retry")}
        </Button>
      }
    />
  );
}
