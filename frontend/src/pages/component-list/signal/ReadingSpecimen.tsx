// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { RichTextRenderer } from "@/components/shared/RichTextRenderer";
import { Prose, ReadingPage, StatusLabel, TotalsLine } from "@/components/signal";
import { Specimen } from "./Specimen";

function paragraph(text: string) {
  return { type: "paragraph", content: [{ type: "text", text }] };
}

function listItem(text: string, nestedList?: object) {
  return { type: "listItem", content: nestedList ? [paragraph(text), nestedList] : [paragraph(text)] };
}

function taskItem(text: string, checked: boolean) {
  return { type: "taskItem", attrs: { checked }, content: [paragraph(text)] };
}

function tableCell(type: "tableHeader" | "tableCell", text: string) {
  return { type, attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [paragraph(text)] };
}

// The specimen goes through the product's own renderer, so Prose is checked against real output:
// nested bullets and numbers, and the task list whose checkbox replaces the marker.
function specimenDocument(t: TFunction) {
  return JSON.stringify({
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: t("signal.gallery.reading.heading") }] },
      paragraph(t("signal.gallery.reading.paragraphOne")),
      paragraph(t("signal.gallery.reading.paragraphTwo")),
      {
        type: "bulletList",
        content: [
          listItem(t("signal.gallery.reading.listOne")),
          listItem(t("signal.gallery.reading.listTwo"), {
            type: "bulletList",
            content: [listItem(t("signal.gallery.reading.listNested"))],
          }),
          listItem(t("signal.gallery.reading.listThree")),
        ],
      },
      {
        type: "orderedList",
        content: [
          listItem(t("signal.gallery.reading.stepOne"), {
            type: "orderedList",
            content: [listItem(t("signal.gallery.reading.stepNested"))],
          }),
          listItem(t("signal.gallery.reading.stepTwo")),
        ],
      },
      {
        type: "taskList",
        content: [
          taskItem(t("signal.gallery.reading.taskOne"), true),
          taskItem(t("signal.gallery.reading.taskTwo"), false),
        ],
      },
      { type: "codeBlock", content: [{ type: "text", text: "pnpm exec vitest run src/components/signal" }] },
      {
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [
              tableCell("tableHeader", t("signal.gallery.reading.tableCheck")),
              tableCell("tableHeader", t("signal.gallery.reading.tableResult")),
            ],
          },
          {
            type: "tableRow",
            content: [
              tableCell("tableCell", t("signal.gallery.reading.tableRowOne")),
              tableCell("tableCell", t("signal.gallery.reading.tableRowOneResult")),
            ],
          },
          {
            type: "tableRow",
            content: [
              tableCell("tableCell", t("signal.gallery.reading.tableRowTwo")),
              tableCell("tableCell", t("signal.gallery.reading.tableRowTwoResult")),
            ],
          },
        ],
      },
    ],
  });
}

export function ReadingSpecimen() {
  const { t, i18n } = useTranslation();

  return (
    <Specimen id="signal-reading" title={t("signal.gallery.reading.title")}>
      <ReadingPage
        marginLabel={t("signal.gallery.reading.marginLabel")}
        margin={
          <section className="space-y-[10px]">
            <h5 className="font-sans text-fine font-bold tracking-normal text-ink-2">{t("signal.gallery.reading.marginHeading")}</h5>
            <StatusLabel kind="waiting" className="text-small">
              {t("signal.gallery.reading.decisionRequested")}
            </StatusLabel>
            <TotalsLine
              items={[
                { key: "sessions", value: 2, label: t("signal.gallery.reading.sessions") },
                { key: "resources", value: 3, label: t("signal.gallery.reading.resources") },
              ]}
            />
          </section>
        }
      >
        <p className="text-small text-ink-2">{t("signal.gallery.reading.origin")}</p>
        <h4 className="mt-[14px] mb-[32px] font-display text-title font-semibold tracking-[-0.015em] text-balance">
          {t("signal.gallery.reading.noteTitle")}
        </h4>
        <Prose>
          <RichTextRenderer key={i18n.language} content={specimenDocument(t)} />
        </Prose>
      </ReadingPage>
    </Specimen>
  );
}
