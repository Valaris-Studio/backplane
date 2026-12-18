// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import {
  SectionHeading,
  StatusLabel,
  StatusSentence,
  TotalsLine,
  type LampKind,
} from "@/components/signal";
import { ArrivalSpecimen } from "./ArrivalSpecimen";
import { FiguresSpecimen } from "./FiguresSpecimen";
import { ReadingSpecimen } from "./ReadingSpecimen";
import { RecencyTrackSpecimen } from "./RecencyTrackSpecimen";
import { Specimen } from "./Specimen";

const LAMP_KINDS: LampKind[] = ["live", "waiting", "failure", "overdue", "review", "idle", "done"];
// Status labels sit in row meta and in the status sentence; the lamps must stay crisp at both sizes.
const LABEL_SIZES = ["text-small", "text-lead"];
const SENTENCE_ANCHOR = { hash: "signal-sentence" };
const HEADING_ID = "signal-primitives-heading";
const RECENCY_TRACK_HEADING_ID = "signal-recency-track-heading";

function SpecimenLink({ children }: { children: ReactNode }) {
  return (
    <a
      href="#signal-heading"
      className="rounded-sm underline decoration-control underline-offset-4 hover:text-foreground hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {children}
    </a>
  );
}

export function SignalShowcase() {
  const { t } = useTranslation();

  return (
    <section aria-labelledby={HEADING_ID} className="space-y-[40px]">
      <div className="space-y-[10px]">
        <SectionHeading id={HEADING_ID} title={t("signal.gallery.title")} actions={<ThemeSwitcher />} />
        <p className="max-w-[68ch] text-body text-ink-2">{t("signal.gallery.intro")}</p>
      </div>

      <Specimen id="signal-lamps" title={t("signal.gallery.lamps.title")}>
        {LABEL_SIZES.map((size) => (
          <ul key={size} role="list" className={`flex flex-wrap items-center gap-x-[24px] gap-y-[8px] ${size}`}>
            {LAMP_KINDS.map((kind) => (
              <li key={kind}>
                <StatusLabel kind={kind}>{t(`signal.gallery.lamps.kind.${kind}`)}</StatusLabel>
              </li>
            ))}
          </ul>
        ))}
        <p className="max-w-[68ch] text-small text-ink-2">{t("signal.gallery.lamps.caption")}</p>
      </Specimen>

      <Specimen id="signal-sentence" title={t("signal.gallery.sentence.title")}>
        <StatusSentence
          label={t("signal.gallery.sentence.label")}
          quiet={t("signal.gallery.sentence.quiet")}
          clauses={[
            { key: "git", count: 1, kind: "failure", label: t("signal.gallery.sentence.gitFailing"), to: SENTENCE_ANCHOR },
            { key: "decisions", count: 2, kind: "waiting", label: t("signal.gallery.sentence.decisions"), to: SENTENCE_ANCHOR },
            { key: "approvals", count: "50+", kind: "waiting", label: t("signal.gallery.sentence.approvals"), to: SENTENCE_ANCHOR },
            { key: "overdue", count: 3, kind: "overdue", label: t("signal.gallery.sentence.overdue"), to: SENTENCE_ANCHOR },
            { key: "live", count: 1, kind: "live", label: t("signal.gallery.sentence.live"), to: SENTENCE_ANCHOR },
          ]}
        />
        <div className="space-y-[4px]">
          <p className="text-fine font-semibold text-muted-foreground">{t("signal.gallery.sentence.quietCaption")}</p>
          <StatusSentence
            label={t("signal.gallery.sentence.label")}
            quiet={t("signal.gallery.sentence.quiet")}
            clauses={[{ key: "decisions", count: 0, kind: "waiting", label: t("signal.gallery.sentence.decisions") }]}
          />
        </div>
      </Specimen>

      <Specimen id="signal-totals" title={t("signal.gallery.totals.title")}>
        <TotalsLine
          items={[
            { key: "boards", value: 17, label: t("signal.gallery.totals.boards"), to: { hash: "signal-totals" } },
            { key: "cards", value: 2124, label: t("signal.gallery.totals.cards") },
            { key: "notes", value: 15, label: t("signal.gallery.totals.notes") },
            { key: "channels", value: 0, label: t("signal.gallery.totals.channels") },
          ]}
        />
      </Specimen>

      <FiguresSpecimen />

      <Specimen id="signal-heading" title={t("signal.gallery.heading.title")}>
        <div className="max-w-[520px] space-y-[24px]">
          <SectionHeading
            as="h4"
            title={t("signal.gallery.heading.sample")}
            count={17}
            actions={<SpecimenLink>{t("signal.gallery.heading.action")}</SpecimenLink>}
          />
          <SectionHeading
            as="h4"
            title={t("signal.gallery.heading.answerTitle")}
            count={5}
            countLabel={t("signal.gallery.heading.answerBreakdown")}
            actions={<SpecimenLink>{t("signal.gallery.heading.action")}</SpecimenLink>}
          />
          {/* Following the link moves focus to the target heading, which an id makes focusable. */}
          <a
            href={`#${RECENCY_TRACK_HEADING_ID}`}
            className="inline-block rounded-sm text-small text-ink-2 underline decoration-control underline-offset-4 hover:text-foreground hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {t("signal.gallery.heading.skipLink")}
          </a>
        </div>
      </Specimen>

      <RecencyTrackSpecimen />
      <ReadingSpecimen />
      <ArrivalSpecimen />
    </section>
  );
}
