// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId } from "react";
import { useTranslation } from "react-i18next";
import { useSortable } from "@dnd-kit/sortable";
import {
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Plus, X } from "lucide-react";
import { HelpIcon } from "./HelpIcon";
import { Button } from "@/components/ui/button";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { FieldError } from "./FieldError";
import { FieldLabel } from "./kinds/FieldLabel";
import type {
  PipelineValidationError,
  SchedulingDef,
} from "../../api/pipelineConfig";

interface SchedulingEditorProps {
  value: SchedulingDef;
  onChange: (next: SchedulingDef) => void;
  knownRoles: string[];
  errorsByPath: Map<string, PipelineValidationError[]>;
}

export function SchedulingEditor({
  value,
  onChange,
  knownRoles,
  errorsByPath,
}: SchedulingEditorProps) {
  const { t } = useTranslation();
  const rootId = useId();
  const fieldId = (name: string) => `${rootId}-${name}`;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIdx = value.priority_order.indexOf(String(active.id));
    const newIdx = value.priority_order.indexOf(String(over.id));
    if (oldIdx < 0 || newIdx < 0) return;
    const next = [...value.priority_order];
    const [moved] = next.splice(oldIdx, 1);
    next.splice(newIdx, 0, moved!);
    onChange({ ...value, priority_order: next });
  }

  function removeRole(role: string) {
    onChange({
      ...value,
      priority_order: value.priority_order.filter((r) => r !== role),
    });
  }

  function addRole(role: string) {
    if (!role || value.priority_order.includes(role)) return;
    onChange({ ...value, priority_order: [...value.priority_order, role] });
  }

  const addable = knownRoles.filter((r) => !value.priority_order.includes(r));

  return (
    <div className="space-y-[16px]">
      <div>
        <h4 className="mb-[8px] flex items-center gap-[6px] text-body font-semibold text-foreground">
          <span>{t("pipelineBuilder.scheduling.priorityOrder")}</span>
          <RichTooltip i18nKey="pipelineBuilder.schedulingPriorityOrder" side="top">
            <HelpIcon topic={t("pipelineBuilder.scheduling.priorityOrder")} />
          </RichTooltip>
        </h4>
        <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
          <SortableContext
            items={value.priority_order}
            strategy={verticalListSortingStrategy}
          >
            <ol className="border-t border-border">
              {value.priority_order.map((role) => (
                <PriorityRow key={role} role={role} onRemove={() => removeRole(role)} />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
        <FieldError errors={errorsByPath.get("scheduling.priority_order")} />

        {addable.length > 0 && (
          <div className="mt-[8px] max-w-[16rem]">
            <label htmlFor={fieldId("addRole")} className="sr-only">
              {t("pipelineBuilder.scheduling.addRole")}
            </label>
            <Select value="" onValueChange={addRole}>
              <SelectTrigger id={fieldId("addRole")}>
                <SelectValue placeholder={t("pipelineBuilder.scheduling.addRole")}>
                  <span className="inline-flex items-center gap-[6px] text-ink-2">
                    <Plus className="size-[14px]" aria-hidden />
                    {t("pipelineBuilder.scheduling.addRole")}
                  </span>
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {addable.map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      <div className="max-w-[24rem]">
        <FieldLabel htmlFor={fieldId("mode")} tooltipKey="pipelineBuilder.schedulingMode">
          {t("pipelineBuilder.scheduling.mode.label")}
        </FieldLabel>
        <Select
          value={value.mode}
          onValueChange={(next) =>
            onChange({ ...value, mode: next as "priority" | "round_robin" })
          }
        >
          <SelectTrigger id={fieldId("mode")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="priority">
              {t("pipelineBuilder.scheduling.mode.priority")}
            </SelectItem>
            <SelectItem value="round_robin">
              {t("pipelineBuilder.scheduling.mode.roundRobin")}
            </SelectItem>
          </SelectContent>
        </Select>
        <p className="mt-[4px] text-small text-muted-foreground">
          {value.mode === "round_robin"
            ? t("pipelineBuilder.scheduling.mode.roundRobinHelp")
            : t("pipelineBuilder.scheduling.mode.priorityHelp")}
        </p>
      </div>
    </div>
  );
}

function PriorityRow({ role, onRemove }: { role: string; onRemove: () => void }) {
  const { t } = useTranslation();
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: role });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };
  return (
    <li
      ref={setNodeRef}
      style={style}
      className={cn(
        "flex min-h-[44px] items-center gap-[8px] border-b border-border bg-background",
        isDragging && "opacity-60",
      )}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={t("pipelineBuilder.scheduling.dragRole", { role })}
        className="inline-flex size-[30px] shrink-0 cursor-grab items-center justify-center rounded-[var(--radius-cap)] text-muted-foreground transition-colors duration-150 ease-out hover:bg-surface-1 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing pointer-coarse:size-[44px]"
      >
        <GripVertical className="size-[16px]" />
      </button>
      <span className="min-w-0 flex-1 font-mono text-body [overflow-wrap:anywhere]">{role}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={onRemove}
        aria-label={t("pipelineBuilder.scheduling.removeRole", { role })}
        className="text-muted-foreground hover:text-failure"
      >
        <X />
      </Button>
    </li>
  );
}
