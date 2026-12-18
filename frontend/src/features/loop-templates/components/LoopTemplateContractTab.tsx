// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { TemplateHelp } from "./TemplateHelp";
import type { ColumnType } from "@/types/kanban";
import { useTemplateDraftContext } from "../hooks/TemplateDraftProvider";
import {
  CONTRACT_FLAGS,
  CONTRACT_CHIP_LISTS,
  readSetupContract,
  writeSetupContract,
  type ContractChipList,
  type SetupContract,
} from "../lib/rails-catalog";

/**
 * The ColumnType union is the single source for this multi-select — the spec's
 * hardest rule is that the platform's column TYPES are this closed set and
 * that `todo`/`in_progress` are column NAMES, not types. Re-listing the
 * strings here would let the two drift; this array is the union's only
 * runtime witness and the type annotation makes a drift a BUILD error.
 */
const COLUMN_TYPES: readonly ColumnType[] = [
  "backlog",
  "active",
  "review",
  "done",
  "blocked",
] as const;

const INPUT_CLASS =
  "h-[36px] w-full max-w-[32rem] rounded-[var(--radius-cap)] border border-control bg-card px-[10px] text-body text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60 pointer-coarse:min-h-[44px]";

const SECTION_HEADING =
  "font-display text-section font-semibold tracking-[-0.005em] text-foreground";

const MACHINE_TERM = "font-data text-figure text-foreground";

const CHECKBOX = "size-[16px] accent-[color:var(--color-primary)] disabled:cursor-not-allowed";

// The slug/templateRef props are the SHELL's routing identity: this tab no
// longer reads them (the draft store is the shell's), but every tab keeps the
// same call signature so the shell mounts them uniformly.
export function LoopTemplateContractTab(_props: { slug: string; templateRef: string }) {
  const { t } = useTranslation();
  const draft = useTemplateDraftContext();
  const [chipDrafts, setChipDrafts] = useState<Record<string, string>>({});

  const content = draft.draft?.content;
  const contract = useMemo(() => readSetupContract(content), [content]);
  const setField = draft.setField;

  const commit = useCallback(
    (next: SetupContract) => {
      setField("content.setup_contract", writeSetupContract(next));
    },
    [setField],
  );

  const toggleColumnType = useCallback(
    (bucket: "required" | "optional", type: ColumnType) => {
      const requiredSet = new Set(contract.required_column_types);
      const optionalSet = new Set(contract.optional_column_types);
      const target = bucket === "required" ? requiredSet : optionalSet;
      const other = bucket === "required" ? optionalSet : requiredSet;

      if (target.has(type)) target.delete(type);
      else {
        target.add(type);
        // Required and optional are mutually exclusive: a type promoted to one
        // bucket must leave the other, or the fit check sees it twice.
        other.delete(type);
      }

      commit({
        ...contract,
        // Order follows the enum, so the stored list is stable regardless of
        // the order an operator happened to click the boxes in.
        required_column_types: COLUMN_TYPES.filter((c) => requiredSet.has(c)),
        optional_column_types: COLUMN_TYPES.filter((c) => optionalSet.has(c)),
      });
    },
    [contract, commit],
  );

  const addChip = useCallback(
    (list: ContractChipList, raw: string) => {
      const value = raw.trim();
      // A blank or duplicate entry is a no-op, not an autosave.
      if (!value || contract[list].includes(value)) return false;
      commit({ ...contract, [list]: [...contract[list], value] });
      return true;
    },
    [contract, commit],
  );

  const removeChip = useCallback(
    (list: ContractChipList, index: number) => {
      commit({
        ...contract,
        [list]: contract[list].filter((_, i) => i !== index),
      });
    },
    [contract, commit],
  );

  if (draft.isLoading || !draft.draft) {
    return (
      <Skeleton
        className="h-64 w-full"
        data-testid="loop-template-contract-loading"
      />
    );
  }

  const readOnly = draft.readOnly;
  const none = t("loopTemplates.contract.summaryNone");

  return (
    <div
      className="flex max-w-[48rem] flex-col gap-[28px]"
      data-testid="loop-template-contract-tab"
    >
      {readOnly && (
        <p
          data-testid="loop-template-contract-readonly"
          className="text-small text-ink-2"
        >
          {t("loopTemplates.contract.readOnly")}
        </p>
      )}

      {(["required", "optional"] as const).map((bucket) => (
        <fieldset key={bucket} className="grid gap-[10px]">
          <legend className="mb-[10px] w-full border-b border-border pb-[8px]">
            <RichTooltip
              i18nKey={`loopTemplates.contract.${bucket}_column_types`}
              side="right"
            >
              <span className={cn(SECTION_HEADING, "cursor-help underline decoration-control decoration-dotted underline-offset-4")}>
                {t(`loopTemplates.contract.${bucket}ColumnTypes`)}
              </span>
            </RichTooltip>
          </legend>
          <div className="flex flex-wrap gap-x-[18px] gap-y-[6px]">
            {COLUMN_TYPES.map((type) => {
              const list =
                bucket === "required"
                  ? contract.required_column_types
                  : contract.optional_column_types;
              return (
                <label
                  key={type}
                  className="flex min-h-[30px] items-center gap-[8px] font-data text-figure text-foreground pointer-coarse:min-h-[44px]"
                >
                  <input
                    type="checkbox"
                    className={CHECKBOX}
                    data-testid={`loop-template-contract-${bucket}-${type}`}
                    disabled={readOnly}
                    checked={list.includes(type)}
                    onChange={() => toggleColumnType(bucket, type)}
                  />
                  {type}
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}

      <fieldset className="grid gap-[6px]">
        <legend className="mb-[10px] w-full border-b border-border pb-[8px]">
          <span className={SECTION_HEADING}>{t("loopTemplates.contract.flags")}</span>
        </legend>
        {CONTRACT_FLAGS.map((flag) => (
          <div key={flag} className="flex items-center gap-[2px]">
            <label className="flex min-h-[30px] items-center gap-[8px] pointer-coarse:min-h-[44px]">
              <input
                type="checkbox"
                className={CHECKBOX}
                data-testid={`loop-template-contract-flag-${flag}`}
                disabled={readOnly}
                checked={contract[flag]}
                onChange={() => commit({ ...contract, [flag]: !contract[flag] })}
              />
              <span className={MACHINE_TERM}>{flag}</span>
            </label>
            <TemplateHelp i18nKey={`loopTemplates.contract.${flag}`} about={flag} />
          </div>
        ))}
      </fieldset>

      {CONTRACT_CHIP_LISTS.map((list) => (
        <section key={list} className="grid gap-[8px]">
          <span className="inline-flex items-center gap-[2px]">
            <label htmlFor={`contract-${list}`} className={MACHINE_TERM}>
              {list}
            </label>
            <TemplateHelp i18nKey={`loopTemplates.contract.${list}`} about={list} />
          </span>
          <ul role="list" className="flex flex-wrap gap-[6px]">
            {contract[list].map((entry, index) => (
              <li
                key={`${entry}-${index}`}
                data-testid={`loop-template-contract-chip-${list}-${index}`}
                className="inline-flex h-[28px] items-center gap-[4px] rounded-[var(--radius-cap)] border border-border bg-surface-1 pl-[8px] pr-[2px] font-data text-figure text-foreground"
              >
                {entry}
                {!readOnly && (
                  <button
                    type="button"
                    aria-label={t("loopTemplates.contract.removeChip", {
                      value: entry,
                    })}
                    className="inline-grid size-[24px] place-items-center rounded-sm text-ink-2 hover:bg-surface-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring pointer-coarse:size-[44px]"
                    onClick={() => removeChip(list, index)}
                  >
                    <X aria-hidden="true" className="size-[14px]" />
                  </button>
                )}
              </li>
            ))}
          </ul>
          <input
            id={`contract-${list}`}
            data-testid={`loop-template-contract-list-${list}`}
            className={INPUT_CLASS}
            disabled={readOnly}
            placeholder={t("loopTemplates.contract.addChip")}
            value={chipDrafts[list] ?? ""}
            onChange={(e) =>
              setChipDrafts((drafts) => ({ ...drafts, [list]: e.target.value }))
            }
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              if (addChip(list, e.currentTarget.value)) {
                setChipDrafts((drafts) => ({ ...drafts, [list]: "" }));
              }
            }}
          />
        </section>
      ))}

      <section className="grid gap-[6px] border-t border-border pt-[12px]">
        <span className="text-small font-semibold text-foreground">
          {t("loopTemplates.contract.summaryLabel")}
        </span>
        <p
          data-testid="loop-template-contract-summary"
          className="text-small text-ink-2"
        >
          {t("loopTemplates.contract.summary", {
            required: contract.required_column_types.join(", ") || none,
            optional: contract.optional_column_types.join(", ") || none,
            flags:
              CONTRACT_FLAGS.filter((flag) => contract[flag]).join(", ") || none,
            keys: contract.definition_keys.join(", ") || none,
          })}
        </p>
      </section>
    </div>
  );
}
