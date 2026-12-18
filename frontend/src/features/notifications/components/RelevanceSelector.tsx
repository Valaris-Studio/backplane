// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId } from "react";
import { useTranslation } from "react-i18next";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { RelevanceScope } from "../api/notifications-api";

interface RelevanceSelectorProps {
  value: RelevanceScope;
  onChange: (scope: RelevanceScope) => void;
  disabled?: boolean;
}

const SCOPES: RelevanceScope[] = ["watching", "everything"];

/**
 * The headline anti-flood lever. `watching` (the default) notifies only for
 * things the user is involved in; `everything` opens up to general workspace
 * activity. Changing it PUTs `relevance_scope` and the backend recomputes the
 * grid's `effective` values (defaults are keyed by scope).
 */
export function RelevanceSelector({
  value,
  onChange,
  disabled,
}: RelevanceSelectorProps) {
  const { t } = useTranslation();
  // A visible label the select is named by: a <label> cannot point at the button trigger.
  const labelId = useId();
  const helpKey =
    value === "watching"
      ? "notifications.prefs.relevance.watchingHelp"
      : "notifications.prefs.relevance.everythingHelp";

  return (
    <div className="space-y-2">
      <span id={labelId} className="block text-body font-semibold text-foreground">
        {t("notifications.prefs.relevance.label")}
      </span>
      <Select
        value={value}
        onValueChange={(next) => onChange(next as RelevanceScope)}
      >
        <SelectTrigger
          aria-labelledby={labelId}
          disabled={disabled}
          className="sm:max-w-md"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SCOPES.map((scope) => (
            <SelectItem key={scope} value={scope}>
              {t(`notifications.prefs.relevance.${scope}`)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="max-w-[65ch] text-small text-ink-2">{t(helpKey)}</p>
    </div>
  );
}
