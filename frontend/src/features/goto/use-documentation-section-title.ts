// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState } from "react";

// The documentation's section titles live in its own lazy chunk; the shell
// loads them only on a documentation route, so every other page's first load
// carries none of them. Until they arrive the caller shows the humanized slug.
export function useDocumentationSectionTitle(sectionSlug: string | undefined, language: string): string | undefined {
  const [loaded, setLoaded] = useState<{ key: string; title: string | undefined } | null>(null);
  const key = sectionSlug ? `${language}:${sectionSlug}` : null;

  useEffect(() => {
    if (!sectionSlug) return;
    let current = true;
    void import("@/pages/documentation/routes").then(({ findSection }) => {
      if (current) setLoaded({ key: `${language}:${sectionSlug}`, title: findSection(sectionSlug, language)?.title });
    });
    return () => {
      current = false;
    };
  }, [sectionSlug, language]);

  return loaded && loaded.key === key ? loaded.title : undefined;
}
