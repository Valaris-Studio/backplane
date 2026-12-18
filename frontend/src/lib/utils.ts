// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// tailwind-merge does not know the named type scale of index.css and would read
// text-lead, text-row and the rest as text colors, dropping the size whenever a
// color such as text-muted-foreground follows it.
const mergeClasses = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [
        { text: ["fine", "figure", "small", "body", "row", "lead", "section", "title", "prose"] },
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return mergeClasses(clsx(inputs));
}
