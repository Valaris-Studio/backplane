// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { EmptyState } from "@/components/layout/EmptyState";
import { buttonVariants } from "@/components/ui/button";
import { useDocumentTitle } from "@/features/goto/use-document-title";

// Rendered for BOTH 404 (no such workspace) and 403 (exists, caller is not a
// member). One surface with one wording on purpose: distinguishing them would
// let anyone confirm a private workspace's existence by typing its slug.
export function WorkspaceNotFoundPage() {
  const { t } = useTranslation();
  const unavailableRef = useRef<HTMLDivElement>(null);
  useEffect(() => { unavailableRef.current?.focus(); }, []);
  useDocumentTitle([t("workspace.notFound.title")]);

  return (
    <div ref={unavailableRef} tabIndex={-1} role="region" aria-label={t("workspace.notFound.title")} data-testid="workspace-not-found" className="focus-visible:outline-none">
      <EmptyState
        // The page's only heading, at the size of the board's not-found.
        className="[&>h2]:text-[24px] [&>h2]:leading-[30px]"
        title={t("workspace.notFound.title")}
        description={t("workspace.notFound.body")}
        action={
          <Link to="/" className={buttonVariants()}>
            {t("shell.notFoundBack")}
          </Link>
        }
      />
    </div>
  );
}
