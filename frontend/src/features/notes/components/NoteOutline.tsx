// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ListTree } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useReducedMotion } from "@/hooks/use-reduced-motion";

export interface OutlineHeading {
  key: string;
  text: string;
  element: HTMLElement;
}

// The outline is navigation over what the note already renders: its top two heading levels.
const OUTLINE_HEADINGS = "h1, h2";
// Fewer than this and an outline only repeats what is on screen.
export const OUTLINE_MIN_HEADINGS = 2;

function sameHeadings(previous: OutlineHeading[], found: HTMLElement[]) {
  return (
    previous.length === found.length &&
    previous.every((heading, index) => heading.element === found[index] && heading.text === found[index]?.textContent?.trim())
  );
}

// Follows the rendered body: the renderer mounts after the sheet and re-renders on refresh.
export function useNoteOutline(container: HTMLElement | null): OutlineHeading[] {
  const [headings, setHeadings] = useState<OutlineHeading[]>([]);

  useEffect(() => {
    if (!container) {
      setHeadings([]);
      return;
    }
    const collect = () => {
      const found = Array.from(container.querySelectorAll<HTMLElement>(OUTLINE_HEADINGS)).filter((heading) =>
        heading.textContent?.trim(),
      );
      setHeadings((previous) =>
        sameHeadings(previous, found)
          ? previous
          : found.map((element, index) => ({ key: `${index}`, text: element.textContent!.trim(), element })),
      );
    };
    collect();
    const observer = new MutationObserver(collect);
    observer.observe(container, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [container]);

  return headings;
}

function useGoToHeading() {
  const reducedMotion = useReducedMotion();
  // Deferred a tick: a menu that was used from the keyboard returns focus to its trigger as it
  // closes, after the item's click; the heading must take focus after that.
  return (heading: HTMLElement) =>
    window.setTimeout(() => {
      heading.scrollIntoView?.({ block: "start", behavior: reducedMotion ? "auto" : "smooth" });
      heading.focus({ preventScroll: true });
    }, 0);
}

const OUTLINE_LINK =
  "block w-full border-l border-border py-1.5 pl-3.5 text-left text-small text-ink-2 transition-colors duration-150 ease-out hover:border-control hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export function NoteOutlineNav({ headings }: { headings: OutlineHeading[] }) {
  const { t } = useTranslation();
  const goTo = useGoToHeading();
  return (
    <nav aria-label={t("notes.reading.outline")}>
      <ul role="list" className="grid">
        {headings.map((heading) => (
          <li key={heading.key}>
            <button type="button" className={OUTLINE_LINK} onClick={() => goTo(heading.element)}>
              {heading.text}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function NoteOutlineMenu({ headings }: { headings: OutlineHeading[] }) {
  const { t } = useTranslation();
  const goTo = useGoToHeading();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="inline-flex min-h-[44px] items-center gap-2.5 rounded-sm text-small text-foreground underline decoration-control decoration-1 underline-offset-4 hover:decoration-current sm:min-h-[32px]">
        <ListTree aria-hidden="true" className="size-4 text-ink-2" />
        {t("notes.reading.outline")}
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {headings.map((heading) => (
          <DropdownMenuItem key={heading.key} onClick={() => goTo(heading.element)}>
            {heading.text}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
