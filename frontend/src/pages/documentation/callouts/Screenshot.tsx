// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Image as ImageIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { useDocumentationCopy } from "../use-documentation-copy";

type AspectRatio = "16:9" | "4:3" | "square";

interface ScreenshotProps {
  description: string | string[];
  alt: string;
  aspectRatio?: AspectRatio;
  caption: string;
  className?: string;
}

// The ratio is a FLOOR, not a cap. Translated bullet lists routinely wrap past
// a 16:9 box at 390px, and a hard `aspect-*` + `overflow-hidden` clipped them.
// clamp() keeps the empty-ish desktop case looking like the intended ratio
// while letting the frame grow to whatever the localized copy actually needs.
const minHeightClassByRatio: Record<AspectRatio, string> = {
  "16:9": "min-h-[clamp(11rem,42vw,24rem)]",
  "4:3": "min-h-[clamp(13rem,56vw,26rem)]",
  square: "min-h-[clamp(15rem,74vw,28rem)]",
};

export function Screenshot({
  description,
  alt,
  aspectRatio = "16:9",
  caption,
  className,
}: ScreenshotProps) {
  const { copy } = useDocumentationCopy();
  const descriptionItems = Array.isArray(description)
    ? description
    : null;

  return (
    <figure
      data-screenshot
      data-alt={alt}
      className={cn("my-6 space-y-2 font-sans", className)}
    >
      {/* A dashed control boundary says "picture still to come" without a fill or a tint. */}
      <div
        data-screenshot-frame
        className={cn(
          "relative flex w-full items-center justify-center rounded-sm border border-dashed border-control px-4 pb-6 pt-12 sm:px-6",
          minHeightClassByRatio[aspectRatio],
        )}
      >
        <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 text-fine font-semibold text-ink-2">
          <ImageIcon className="size-3.5" aria-hidden />
          {copy.shell.screenshotPlaceholder}
        </span>
        <div className="max-w-prose text-small text-ink-2">
          {descriptionItems ? (
            <ul className="list-disc space-y-1 pl-5 marker:text-muted-foreground">
              {descriptionItems.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
          ) : (
            <p>{description as string}</p>
          )}
        </div>
      </div>
      <figcaption className="text-small text-muted-foreground">
        {caption}
      </figcaption>
    </figure>
  );
}
