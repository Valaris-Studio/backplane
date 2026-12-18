// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { PRODUCT_NAME } from "./product-name";

// Generated brand assets — see brand/README.md; regenerate with `pnpm brand:assets`.
// The light variant reads best on both themes, so it is used unconditionally.
// Pass alt="" when the product name is already written next to the mark.
export function BrandLogo({ className, alt = PRODUCT_NAME }: { className?: string; alt?: string }) {
  return <img src="/brand/logo-light.webp" alt={alt} className={className} />;
}
