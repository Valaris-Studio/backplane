// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** The preview's place while its file is fetched or parsed; says so after two seconds. */
export function PreviewLoading({ heightClassName = "h-[40vh]" }: { heightClassName?: string }) {
  const { t } = useTranslation();
  return (
    <SkeletonRegion label={t("resources.loadingPreview")}>
      <Skeleton className={cn(heightClassName, "w-full")} />
    </SkeletonRegion>
  );
}
