// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMemo } from "react";
import { useLocation } from "react-router-dom";
import { useDocsBasePath } from "./use-docs-base-path";

// Read from the address, not route params: the frame that needs it is the
// parent route, which never sees its child's :sectionSlug.
export function useCurrentDocumentationSlug(): string | undefined {
  const basePath = useDocsBasePath();
  const { pathname } = useLocation();
  return useMemo(() => {
    if (pathname === basePath || pathname === `${basePath}/`) return undefined;
    const remainder = pathname.replace(`${basePath}/`, "");
    return remainder.split("/")[0] || undefined;
  }, [basePath, pathname]);
}
