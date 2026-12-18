// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface Props {
  value: string[];
  onChange: (next: string[]) => void;
  id?: string;
}

export function ToolDenyEditor({ value, onChange, id }: Props) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState("");

  function addPattern() {
    const trimmed = draft.trim();
    if (!trimmed || value.includes(trimmed)) {
      setDraft("");
      return;
    }
    onChange([...value, trimmed]);
    setDraft("");
  }

  function removePattern(index: number) {
    onChange(value.filter((_, i) => i !== index));
  }

  return (
    <div id={id} data-testid="tool-deny-editor" className="space-y-[8px]">
      {value.length === 0 ? (
        <p className="text-small text-muted-foreground">
          {t("pipelineBuilder.llm.toolPolicy.empty")}
        </p>
      ) : (
        <ul role="list" className="border-t border-border">
          {value.map((pattern, index) => (
            <li
              key={index}
              data-testid={`tool-deny-row-${index}`}
              className="flex min-h-[36px] items-center justify-between gap-[8px] border-b border-border"
            >
              <code className="min-w-0 font-mono text-small [overflow-wrap:anywhere]">{pattern}</code>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => removePattern(index)}
                className="text-muted-foreground hover:text-failure"
                aria-label={t("pipelineBuilder.llm.toolPolicy.removePattern", {
                  pattern,
                })}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-center gap-[8px]">
        <Input
          data-testid="tool-deny-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addPattern();
            }
          }}
          placeholder={t("pipelineBuilder.llm.toolPolicy.addPlaceholder")}
          aria-label={t("pipelineBuilder.llm.toolPolicy.addPlaceholder")}
          className="font-mono"
        />
        <Button type="button" variant="outline" onClick={addPattern} className="shrink-0">
          <Plus />
          {t("pipelineBuilder.llm.toolPolicy.addPattern")}
        </Button>
      </div>
    </div>
  );
}
