// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { HelpCircle } from "lucide-react";
import { RichTextEditor } from "@/components/shared/RichTextEditor";
import { Prose } from "@/components/signal";
import { RichTooltip } from "@/components/ui/rich-tooltip";

interface Props {
  value: string;
  onChange: (value: string) => void;
  workspaceSlug: string;
}

export function ScopeSection({ value, onChange, workspaceSlug }: Props) {
  const { t } = useTranslation();

  return (
    <div className="space-y-2">
      <label className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-2">
        {t("definitions.scopeLabel")}
        <RichTooltip i18nKey="workspace.definitions.scope" side="right">
          <HelpCircle
            aria-label={t("definitions.scopeHelp")}
            className="h-3.5 w-3.5 text-muted-foreground"
          />
        </RichTooltip>
      </label>
      <Prose>
        <RichTextEditor
          content={value}
          onChange={onChange}
          placeholder={t("definitions.scopePlaceholder")}
          workspaceSlug={workspaceSlug}
          className="min-h-[220px] max-h-[70vh] overflow-y-auto border-control bg-transparent"
          toolbarClassName="bg-paper"
        />
      </Prose>
    </div>
  );
}
