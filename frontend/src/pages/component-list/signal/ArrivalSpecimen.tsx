// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useRef, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Figure, playPlaneArrival } from "@/components/signal";
import { Specimen } from "./Specimen";

export function ArrivalSpecimen() {
  const { t } = useTranslation();
  const destinationRef = useRef<HTMLSpanElement>(null);

  function playArrival(event: MouseEvent<HTMLButtonElement>) {
    if (!destinationRef.current) return;
    playPlaneArrival(destinationRef.current, { from: event.currentTarget.getBoundingClientRect() });
  }

  return (
    <Specimen id="signal-arrival" title={t("signal.gallery.arrival.title")}>
      <div className="flex flex-wrap items-center gap-x-[160px] gap-y-[20px]">
        <Button type="button" variant="outline" onClick={playArrival}>
          {t("signal.gallery.arrival.play")}
        </Button>
        <span ref={destinationRef} className="inline-flex items-baseline gap-[8px] font-display text-lead font-semibold">
          {t("signal.gallery.arrival.target")}
          <Figure className="font-bold">906</Figure>
        </span>
      </div>
      <p className="max-w-[68ch] text-small text-ink-2">{t("signal.gallery.arrival.caption")}</p>
    </Specimen>
  );
}
