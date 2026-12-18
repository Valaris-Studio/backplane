// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { formatShortDate, formatWhen } from "@/lib/format";

export type CollectionTimestampKind = "created" | "updated";

/** "Actualizado hace 3 min" / "Actualizado el 16 oct": one sentence per locale for a row's stamp. */
export function useCollectionTimestamp() {
  const { t } = useTranslation();

  return useCallback(
    (kind: CollectionTimestampKind, value: string): string => {
      const when = formatWhen(value);
      if (!when) return "";
      // formatWhen answers with the short date once the moment is past its
      // relative window; that form takes a preposition ("el", "em"), the
      // relative one does not, so the key follows the kind of answer.
      if (when === formatShortDate(value)) {
        return kind === "created" ? t("collection.createdOn", { date: when }) : t("collection.updatedOn", { date: when });
      }
      return kind === "created" ? t("collection.createdAgo", { ago: when }) : t("collection.updatedAgo", { ago: when });
    },
    [t],
  );
}
