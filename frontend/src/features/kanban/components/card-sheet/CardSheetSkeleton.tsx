// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";

// The sheet's own shape while the card is on its way: the head (crumb, title, state
// row), the tabs, then the paper beside the margin.
export function CardSheetSkeleton({ label }: { label: string }) {
  return (
    <div className="flex-1 overflow-hidden px-[16px] pb-[24px] pt-[56px] sm:pl-[30px] sm:pr-[28px] sm:pt-[26px]">
      <SkeletonRegion label={label} className="grid gap-[12px]">
        <Skeleton className="h-[12px] w-[150px]" />
        <Skeleton className="h-[26px] w-[62%]" />
        <Skeleton className="h-[14px] w-[44%]" />
        <div className="mt-[14px] flex gap-[20px] border-b border-border pb-[10px]">
          <Skeleton className="h-[14px] w-[56px]" />
          <Skeleton className="h-[14px] w-[72px]" />
          <Skeleton className="h-[14px] w-[64px]" />
        </div>
        <div className="mt-[12px] grid gap-[24px] sm:grid-cols-[minmax(0,1fr)_168px]">
          <Skeleton className="h-[140px] rounded-[4px]" />
          <div className="grid content-start gap-[10px]">
            <Skeleton className="h-[12px] w-[88px]" />
            <Skeleton className="h-[24px]" />
            <Skeleton className="h-[24px]" />
            <Skeleton className="h-[12px] w-[72px]" />
          </div>
        </div>
      </SkeletonRegion>
    </div>
  );
}
