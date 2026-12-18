// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Lightbulb } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { RichTooltipCallout, RichTooltipLink, RichTooltipPanel, RichTooltipRow } from "@/components/ui/rich-tooltip";

// Hrefs authored in the catalog without a leading slash are workspace-relative,
// as RichTooltip reads them.
function resolveHref(href: string, slug: string): string {
  if (/^https?:\/\//i.test(href) || href.startsWith("/")) return href;
  return `/${slug}/${href}`;
}

function Rows({ rows }: { rows: RichTooltipRow[] }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-[12px] gap-y-[4px] text-small">
      {rows.map((row) => (
        <div key={row.label} className="contents">
          <dt className="font-medium text-muted-foreground">{row.label}</dt>
          <dd className="font-data text-figure text-foreground">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Callouts({ callouts }: { callouts: RichTooltipCallout[] }) {
  return (
    <ul className="grid gap-[6px]">
      {callouts.map((callout) => (
        <li key={callout.text} className="flex items-start gap-[8px] rounded-[var(--radius-sm)] bg-surface-2 px-[8px] py-[6px] text-small text-foreground">
          <Lightbulb aria-hidden className="mt-[2px] size-[14px] shrink-0" />
          <span>{callout.text}</span>
        </li>
      ))}
    </ul>
  );
}

function Links({ links, slug }: { links: RichTooltipLink[]; slug: string }) {
  return (
    <ul className="grid gap-[4px]">
      {links.map((link) => (
        <li key={link.href}>
          <Link
            to={resolveHref(link.href, slug)}
            className="text-small font-semibold text-foreground underline decoration-control underline-offset-4 hover:decoration-foreground"
          >
            {link.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * On a phone, the column head's one help panel (the same `panel` the desktop
 * head's help opens: name, type, count, merge gate, documentation), opened
 * from the column's ⋯ because the folded row has no room for a help stop.
 */
export function ColumnHelpDialog({
  open,
  onOpenChange,
  name,
  summary,
  panel,
  slug,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  summary: string;
  panel: RichTooltipPanel;
  slug: string;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100vh-32px)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("kanban.board.column.aboutTitle", { name })}</DialogTitle>
          <DialogDescription>{summary}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-[14px]">
          {panel.callouts?.length ? <Callouts callouts={panel.callouts} /> : null}
          {panel.sections?.map((section) => (
            <section key={section.title} className="grid gap-[6px]">
              <h3 className="font-display text-[15px] font-semibold leading-[20px] text-foreground">{section.title}</h3>
              {section.summary ? <p className="text-small text-ink-2">{section.summary}</p> : null}
              {section.rows?.length ? <Rows rows={section.rows} /> : null}
              {section.callouts?.length ? <Callouts callouts={section.callouts} /> : null}
              {section.links?.length ? <Links links={section.links} slug={slug} /> : null}
            </section>
          ))}
          {panel.links?.length ? <Links links={panel.links} slug={slug} /> : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
