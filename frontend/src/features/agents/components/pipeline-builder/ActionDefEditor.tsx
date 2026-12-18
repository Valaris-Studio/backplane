// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TagInput } from "@/components/shared/TagInput";
import { FieldCheckbox } from "./FieldCheckbox";
import { FieldError } from "./FieldError";
import { FieldLabel } from "./kinds/FieldLabel";
import type { ActionDef, PipelineValidationError } from "../../api/pipelineConfig";

const COLUMN_TYPES = ["", "backlog", "active", "review", "done"] as const;

interface ActionDefEditorProps {
  value: ActionDef;
  onChange: (next: ActionDef) => void;
  knownRoles: string[];
  fieldPath: string;
  errorsByPath: Map<string, PipelineValidationError[]>;
  // Nested branches come from conditional actions — we disable further nesting
  // at depth > 0 to keep the shape representable (the engine allows deeper
  // nesting but the UI doesn't.)
  depth?: number;
}

export function ActionDefEditor({
  value,
  onChange,
  knownRoles,
  fieldPath,
  errorsByPath,
  depth = 0,
}: ActionDefEditorProps) {
  const { t } = useTranslation();
  const rootId = useId();
  const fieldId = (name: string) => `${rootId}-${name}`;

  const patch = (diff: Partial<ActionDef>) => onChange({ ...value, ...diff });

  const conditional = Boolean(value.conditional);

  return (
    <div className="space-y-[12px]">
      <div className="grid gap-[12px] sm:grid-cols-2">
        <div>
          <FieldLabel htmlFor={fieldId("moveToColumnType")}>
            {t("pipelineBuilder.action.moveToColumnType")}
          </FieldLabel>
          <Select
            value={value.move_to_column_type ?? ""}
            onValueChange={(v) => patch({ move_to_column_type: v })}
          >
            <SelectTrigger id={fieldId("moveToColumnType")}>
              <SelectValue placeholder={t("pipelineBuilder.action.stay")}>
                {value.move_to_column_type || t("pipelineBuilder.action.stay")}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {COLUMN_TYPES.map((col) => (
                <SelectItem key={col || "stay"} value={col}>
                  {col || t("pipelineBuilder.action.stay")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldError
            errors={errorsByPath.get(`${fieldPath}.move_to_column_type`)}
          />
        </div>

        <div>
          <FieldLabel htmlFor={fieldId("wakeRoles")} tooltipKey="pipelineBuilder.wakeRoles">
            {t("pipelineBuilder.action.wakeRoles")}
          </FieldLabel>
          <TagInput
            id={fieldId("wakeRoles")}
            tags={value.wake_roles ?? []}
            onChange={(tags) => patch({ wake_roles: tags })}
            placeholder={knownRoles.join(", ") || t("common.add")}
          />
          <FieldError errors={errorsByPath.get(`${fieldPath}.wake_roles`)} />
        </div>

        <div>
          <FieldLabel htmlFor={fieldId("addLabel")}>
            {t("pipelineBuilder.action.addLabel")}
          </FieldLabel>
          <Input
            id={fieldId("addLabel")}
            value={value.add_label ?? ""}
            onChange={(e) => patch({ add_label: e.target.value })}
          />
        </div>
        <div>
          <FieldLabel htmlFor={fieldId("removeLabel")}>
            {t("pipelineBuilder.action.removeLabel")}
          </FieldLabel>
          <Input
            id={fieldId("removeLabel")}
            value={value.remove_label ?? ""}
            onChange={(e) => patch({ remove_label: e.target.value })}
          />
        </div>
      </div>

      <div className="grid gap-[8px] sm:grid-cols-2">
        <FieldCheckbox
          label={t("pipelineBuilder.action.stayInColumn")}
          checked={Boolean(value.stay_in_column)}
          onChange={(v) => patch({ stay_in_column: v })}
        />
        <FieldCheckbox
          label={t("pipelineBuilder.action.unassign")}
          checked={Boolean(value.unassign)}
          onChange={(v) => patch({ unassign: v })}
        />
        <FieldCheckbox
          label={t("pipelineBuilder.action.unassignSelf")}
          checked={Boolean(value.unassign_self)}
          onChange={(v) => patch({ unassign_self: v })}
        />
        <FieldCheckbox
          label={t("pipelineBuilder.action.cleanupReviewNotes")}
          checked={Boolean(value.cleanup_review_notes)}
          onChange={(v) => patch({ cleanup_review_notes: v })}
        />
        <FieldCheckbox
          label={t("pipelineBuilder.action.createReviewNote")}
          checked={Boolean(value.create_review_note)}
          onChange={(v) => patch({ create_review_note: v })}
        />
        <FieldCheckbox
          label={t("pipelineBuilder.action.appendLearning")}
          checked={Boolean(value.append_learning)}
          onChange={(v) => patch({ append_learning: v })}
        />
        {depth === 0 && (
          <FieldCheckbox
            label={t("pipelineBuilder.action.conditional")}
            description={t("pipelineBuilder.action.conditionalDescription")}
            checked={conditional}
            onChange={(v) => patch({ conditional: v, branches: v ? (value.branches ?? {}) : undefined })}
            tooltipKey="pipelineBuilder.conditionalAction"
          />
        )}
      </div>

      {depth === 0 && conditional && (
        <BranchesEditor
          branches={value.branches ?? {}}
          onChange={(next) => patch({ branches: next })}
          knownRoles={knownRoles}
          fieldPath={`${fieldPath}.branches`}
          errorsByPath={errorsByPath}
        />
      )}
    </div>
  );
}

interface BranchesEditorProps {
  branches: Record<string, ActionDef>;
  onChange: (next: Record<string, ActionDef>) => void;
  knownRoles: string[];
  fieldPath: string;
  errorsByPath: Map<string, PipelineValidationError[]>;
}

function BranchesEditor({
  branches,
  onChange,
  knownRoles,
  fieldPath,
  errorsByPath,
}: BranchesEditorProps) {
  const { t } = useTranslation();
  const entries = Object.entries(branches);

  function updateKey(oldKey: string, newKey: string) {
    if (!newKey || newKey === oldKey) return;
    if (newKey in branches) return;
    const next: Record<string, ActionDef> = {};
    for (const [k, v] of Object.entries(branches)) {
      next[k === oldKey ? newKey : k] = v;
    }
    onChange(next);
  }

  function updateValue(key: string, value: ActionDef) {
    onChange({ ...branches, [key]: value });
  }

  function removeKey(key: string) {
    const next = { ...branches };
    delete next[key];
    onChange(next);
  }

  function addBranch() {
    const base = "decision";
    let idx = 1;
    while (`${base}_${idx}` in branches) idx += 1;
    onChange({ ...branches, [`${base}_${idx}`]: {} });
  }

  return (
    <div className="space-y-[10px] border-t border-border pt-[12px]">
      <p className="text-body font-semibold text-foreground">
        {t("pipelineBuilder.action.branches")}
      </p>
      {entries.length === 0 && (
        <p className="text-small text-muted-foreground">
          {t("pipelineBuilder.action.branchesEmpty")}
        </p>
      )}
      {entries.map(([key, branchAction]) => (
        // A nested branch is indented on a rule rather than boxed inside its parent.
        <div key={key} className="space-y-[10px] border-l border-control pl-[12px]">
          <div className="flex items-center gap-[8px]">
            <Input
              value={key}
              onChange={(e) => updateKey(key, e.target.value)}
              placeholder={t("pipelineBuilder.action.decisionKey")}
              aria-label={t("pipelineBuilder.action.decisionKey")}
              className="flex-1 font-mono"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => removeKey(key)}
              aria-label={t("pipelineBuilder.action.removeBranch", { key })}
              className="text-muted-foreground hover:text-failure"
            >
              <Trash2 />
            </Button>
          </div>
          <ActionDefEditor
            value={branchAction}
            onChange={(v) => updateValue(key, v)}
            knownRoles={knownRoles}
            fieldPath={`${fieldPath}.${key}`}
            errorsByPath={errorsByPath}
            depth={1}
          />
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={addBranch}>
        <Plus />
        {t("pipelineBuilder.action.addBranch")}
      </Button>
    </div>
  );
}
