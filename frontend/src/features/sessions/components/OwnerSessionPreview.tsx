// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SectionHeading } from "@/components/signal";
import { ContextLink } from "@/components/shared/ContextLink";
import { TOUCH_TARGET } from "@/features/dashboard/utils/link-styles";
import { cn } from "@/lib/utils";

const SECTION_LINK =
  "rounded-sm underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 ease-out hover:text-foreground hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export function OwnerSessionPreview({ viewAllHref, children }: { viewAllHref?: string; children: ReactNode }) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <section aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`} className="min-w-0">
      <SectionHeading
        id={`${id}-title`}
        title={t("sessions.discovery.title")}
        actions={viewAllHref ? <ContextLink to={viewAllHref} className={cn(SECTION_LINK, TOUCH_TARGET)}>{t("sessions.discovery.viewAll")}</ContextLink> : undefined}
      />
      <p id={`${id}-description`} className="sr-only">{t("sessions.discovery.description")}</p>
      {children}
    </section>
  );
}
