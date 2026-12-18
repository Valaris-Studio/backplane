// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import { cn } from "@/lib/utils";

export interface SettingsSectionLink {
  id: string;
  label: string;
}

interface SettingsSectionIndexProps {
  sections: SettingsSectionLink[];
  className?: string;
  dialogBody?: RefObject<HTMLElement | null>;
  label?: string;
}

export function SettingsSectionIndex({ sections, className, dialogBody, label }: SettingsSectionIndexProps) {
  const { t } = useTranslation();
  const { hash } = useLocation();
  const [current, setCurrent] = useState<string>();
  const ids = sections.map(({ id }) => id).join(" ");

  useEffect(() => {
    const body = dialogBody?.current;
    const scroller = body ?? window;
    const targets = ids.split(" ").flatMap((id) => document.getElementById(id) ?? []);

    function onFocus(event: FocusEvent) {
      const focused = targets.find((section) => section.contains(event.target as Node));
      if (focused) setCurrent(focused.id);
    }

    function onScroll() {
      const frame = body?.getBoundingClientRect();
      const top = (frame?.top ?? 0) + (body ? parseFloat(getComputedStyle(body).scrollPaddingTop) || 0 : 0);
      const jumpedTo = targets.find((section) => section === document.activeElement);
      // Neighbouring headings can share the last scroll position. Keep the
      // chosen heading current as long as it is still in view.
      if (jumpedTo) {
        const y = jumpedTo.getBoundingClientRect().top;
        if (y >= top - 1 && y < (frame?.bottom ?? window.innerHeight)) {
          setCurrent(jumpedTo.id);
          return;
        }
      }
      const viewport = body ?? document.documentElement;
      const offset = body?.scrollTop ?? window.scrollY;
      const atEnd = offset > 0 && offset + viewport.clientHeight >= viewport.scrollHeight - 1;
      // At the scroll limit a short final section can never reach the top.
      const active = atEnd
        ? targets.at(-1)
        : targets.filter((section) => {
            const margin = body ? 0 : parseFloat(getComputedStyle(section).scrollMarginTop) || 0;
            return section.getBoundingClientRect().top <= top + margin + 2;
          }).at(-1);
      setCurrent((active ?? targets[0])?.id);
    }

    scroller.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("focusin", onFocus);
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      document.removeEventListener("focusin", onFocus);
    };
  }, [dialogBody, ids]);

  useEffect(() => {
    if (!dialogBody) setCurrent(hash.slice(1));
  }, [dialogBody, hash]);

  const activeId = sections.find(({ id }) => id === current)?.id ?? sections[0]?.id;
  return (
    <nav aria-label={label ?? t("settings.sectionIndex.label")} className={className}>
      {!dialogBody && (
        <p className="mb-2 text-small font-bold text-ink-2">{t("settings.sectionIndex.label")}</p>
      )}
      <ul role="list" className={cn(
        "grid grid-cols-2 gap-1",
        dialogBody ? "@[720px]:grid-cols-1" : "sm:grid-cols-3 xl:grid-cols-1",
      )}>
        {sections.map((section) => {
          const selected = activeId === section.id;
          const styles = cn(
            "flex min-h-[44px] w-full items-center rounded-[var(--radius-cap)] px-[10px] py-[6px] text-left text-small transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-[44px]",
            dialogBody ? "@[720px]:min-h-[36px]" : "xl:min-h-[36px]",
            selected
              ? "bg-surface-2 font-bold text-foreground ring-1 ring-inset ring-control"
              : "font-medium text-ink-2 hover:bg-surface-1 hover:text-foreground",
          );
          return (
            <li key={section.id}>
              {dialogBody ? (
                <button
                  type="button"
                  aria-controls={section.id}
                  aria-current={selected ? "location" : undefined}
                  className={styles}
                  onClick={() => {
                    const target = document.getElementById(section.id);
                    target?.focus({ preventScroll: true });
                    target?.scrollIntoView?.({ block: "start" });
                  }}
                >
                  {section.label}
                </button>
              ) : (
                <a
                  href={`#${section.id}`}
                  aria-current={selected ? "location" : undefined}
                  className={styles}
                >
                  {section.label}
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
