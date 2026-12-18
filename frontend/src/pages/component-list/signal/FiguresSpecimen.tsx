// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Figure, Row, RowList } from "@/components/signal";
import { formatByteFigure, formatPercentage, formatUsd } from "@/lib/format";
import { Specimen } from "./Specimen";

const SPECIMEN_COMMIT = "c46017fb";

// One column of mixed figures, formatted by the product's own helpers in the active language,
// so the face each one takes and the column's alignment can be checked in every locale.
export function FiguresSpecimen() {
  const { t } = useTranslation();
  const rows = [
    { key: "integer", value: 2124 },
    { key: "decimal", value: 4.25 },
    { key: "currency", value: formatUsd(0.71) },
    { key: "currencyPrecise", value: formatUsd(0.1169, { minimumFractionDigits: 4, maximumFractionDigits: 4 }) },
    { key: "size", value: formatByteFigure(67) },
    { key: "sizeDecimal", value: formatByteFigure(1_258_291) },
    { key: "percentage", value: formatPercentage(0.66) },
    { key: "identifier", value: SPECIMEN_COMMIT },
  ];

  return (
    <Specimen id="signal-figures" title={t("signal.gallery.figures.title")}>
      <RowList aria-label={t("signal.gallery.figures.title")} className="max-w-[360px]">
        {rows.map(({ key, value }) => (
          <Row key={key} className="grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[20px] text-small text-ink-2">
            <span>{t(`signal.gallery.figures.${key}`)}</span>
            <Figure className="text-figure text-right text-foreground">{value}</Figure>
          </Row>
        ))}
      </RowList>
      <p className="max-w-[68ch] text-small text-ink-2">{t("signal.gallery.figures.caption")}</p>
    </Specimen>
  );
}
