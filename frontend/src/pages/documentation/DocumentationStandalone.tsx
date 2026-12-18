// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { DocumentationPage } from "@/pages/DocumentationPage";
import { GlobalBar } from "@/components/layout/GlobalBar";
import { MAIN_CONTENT_ID } from "@/components/layout/main-content-id";
import { useDocumentTitle } from "@/features/goto/use-document-title";
import { findSection } from "./routes";
import { useCurrentDocumentationSlug } from "./use-current-documentation-slug";
import { useDocumentationCopy } from "./use-documentation-copy";

// Chrome for the slug-independent /documentation route: the same docs frame
// the app shell hosts, readable with zero workspaces and while signed out
// (fresh installs, OSS evaluators). The public bar makes no request that needs
// a session. Its height is --topbar-height, which the table of contents'
// sticky offset assumes. This title effect runs after the bar's (parent after
// child), so the section and the documentation name the tab.
export function DocumentationStandalone() {
  const { copy, locale } = useDocumentationCopy();
  const currentSlug = useCurrentDocumentationSlug();
  const sectionTitle = currentSlug ? findSection(currentSlug, locale)?.title : undefined;
  useDocumentTitle([sectionTitle, copy.shell.title]);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <GlobalBar publicPage />
      <main
        id={MAIN_CONTENT_ID}
        tabIndex={-1}
        className="mx-auto w-full max-w-[1240px] px-[16px] pt-7 pb-14 focus:outline-none md:px-10"
      >
        <DocumentationPage />
      </main>
    </div>
  );
}
