// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FieldError } from "./FieldError";
import type {
  PipelineValidationError,
  SensorDef,
} from "../../api/pipelineConfig";

interface SensorListEditorProps {
  sensors: SensorDef[];
  onChange: (next: SensorDef[]) => void;
  catalog: Array<{ name: string; description?: string | null }>;
  fieldPath: string;
  errorsByPath: Map<string, PipelineValidationError[]>;
}

export function SensorListEditor({
  sensors,
  onChange,
  catalog,
  fieldPath,
  errorsByPath,
}: SensorListEditorProps) {
  const { t } = useTranslation();
  const rootId = useId();
  const fieldId = (idx: number, name: string) => `${rootId}-${idx}-${name}`;
  const catalogNames = catalog.map((c) => c.name);
  // Fallback if no agent has yet reported a catalog.
  const fallback = ["go-test", "conflict-check", "pr-overlap"];
  const options = catalogNames.length > 0 ? catalogNames : fallback;

  function update(idx: number, patch: Partial<SensorDef>) {
    onChange(sensors.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  }

  function remove(idx: number) {
    onChange(sensors.filter((_, i) => i !== idx));
  }

  function add() {
    onChange([
      ...sensors,
      { name: options[0] ?? "", config: {}, on_pass: "", on_fail: "" },
    ]);
  }

  return (
    <div className="space-y-[10px]">
      {sensors.length === 0 && (
        <p className="text-small text-muted-foreground">
          {t("pipelineBuilder.sensors.empty")}
        </p>
      )}
      {sensors.map((sensor, idx) => {
        const configJson = (() => {
          try {
            return JSON.stringify(sensor.config ?? {}, null, 2);
          } catch {
            return "{}";
          }
        })();
        return (
          <div
            key={idx}
            className="space-y-[10px] border-b border-border pb-[12px]"
          >
            <div className="flex items-start gap-[8px]">
              <div className="min-w-0 flex-1">
                <label htmlFor={fieldId(idx, "name")} className="sr-only">
                  {t("pipelineBuilder.sensors.selectName")}
                </label>
                <Select
                  value={sensor.name}
                  onValueChange={(v) => update(idx, { name: v })}
                >
                  <SelectTrigger id={fieldId(idx, "name")}>
                    <SelectValue placeholder={t("pipelineBuilder.sensors.selectName")}>
                      {sensor.name || t("pipelineBuilder.sensors.selectName")}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {options.map((name) => (
                      <SelectItem key={name} value={name}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldError errors={errorsByPath.get(`${fieldPath}[${idx}].name`)} />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => remove(idx)}
                aria-label={t("pipelineBuilder.sensors.remove", {
                  name: sensor.name || t("pipelineBuilder.sensors.selectName"),
                })}
                className="text-muted-foreground hover:text-failure"
              >
                <Trash2 />
              </Button>
            </div>

            <div className="grid gap-[10px] sm:grid-cols-2">
              <div>
                <label
                  htmlFor={fieldId(idx, "onPass")}
                  className="mb-[6px] block text-fine font-semibold text-ink-2"
                >
                  {t("pipelineBuilder.sensors.onPass")}
                </label>
                <Input
                  id={fieldId(idx, "onPass")}
                  value={sensor.on_pass ?? ""}
                  onChange={(e) => update(idx, { on_pass: e.target.value })}
                  className="font-mono"
                />
              </div>
              <div>
                <label
                  htmlFor={fieldId(idx, "onFail")}
                  className="mb-[6px] block text-fine font-semibold text-ink-2"
                >
                  {t("pipelineBuilder.sensors.onFail")}
                </label>
                <Input
                  id={fieldId(idx, "onFail")}
                  value={sensor.on_fail ?? ""}
                  onChange={(e) => update(idx, { on_fail: e.target.value })}
                  className="font-mono"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor={fieldId(idx, "config")}
                className="mb-[6px] block text-fine font-semibold text-ink-2"
              >
                {t("pipelineBuilder.sensors.config")}
              </label>
              <Textarea
                id={fieldId(idx, "config")}
                value={configJson}
                onChange={(e) => {
                  try {
                    const parsed = JSON.parse(e.target.value || "{}");
                    if (parsed && typeof parsed === "object") {
                      update(idx, { config: parsed });
                    }
                  } catch {
                    // Keep raw text in UI via rerender; the parent doesn't update
                    // until the JSON is valid. Intentional — invalid JSON is
                    // dropped silently rather than propagated.
                  }
                }}
                className="min-h-[72px] font-mono text-small"
              />
            </div>
          </div>
        );
      })}
      <Button type="button" variant="outline" size="sm" onClick={add}>
        <Plus />
        {t("pipelineBuilder.sensors.add")}
      </Button>
    </div>
  );
}
