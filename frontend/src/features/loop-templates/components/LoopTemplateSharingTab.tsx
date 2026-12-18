// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Lamp } from "@/components/signal";
import { Skeleton } from "@/components/ui/skeleton";
import { ExportButton } from "@/components/export/export-button";
import { useWorkspaceAdmin } from "@/hooks/useWorkspaceAdmin";
import { isApiError } from "@/lib/api-error";
import { loopTemplateKeys } from "@/lib/query-keys";
import {
  fetchLoopTemplate,
  importLoopTemplate,
  lintLoopTemplate,
  type LoopTemplateImportResult,
} from "../api/loop-templates";
import { findingsFrom } from "../lib/publish-findings";

const SECTION_HEADING =
  "border-b border-border pb-[8px] font-display text-section font-semibold tracking-[-0.005em] text-foreground";

/**
 * Share a loop template as a bundle file, and take one back in.
 *
 * Export is a member capability and always visible; import is admin-only
 * (`get_workspace_admin` + `forbid_agent_callers` on the route), so the
 * controls are hidden rather than disabled for everyone else — a non-admin
 * has no path to a successful POST and a disabled button would only invite
 * the attempt.
 */
export function LoopTemplateSharingTab({
  slug,
  templateRef,
}: {
  slug: string;
  templateRef: string;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isAdmin } = useWorkspaceAdmin(slug);
  const fileInput = useRef<HTMLInputElement>(null);

  const [preview, setPreview] = useState<LoopTemplateImportResult | null>(null);
  const [bundle, setBundle] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);

  const detail = useQuery({
    queryKey: loopTemplateKeys.detail(slug, templateRef),
    queryFn: () => fetchLoopTemplate(slug, templateRef),
  });

  const lint = useQuery({
    queryKey: [...loopTemplateKeys.detail(slug, templateRef), "lint"],
    queryFn: () => lintLoopTemplate(slug, templateRef),
  });

  const runImport = useMutation({
    mutationFn: ({ payload, dryRun }: { payload: unknown; dryRun: boolean }) =>
      importLoopTemplate(slug, payload, { dryRun }),
    onSuccess: (result) => {
      setError(null);
      if (result.dry_run) {
        setPreview(result);
        return;
      }
      // A committed import lands a DRAFT; the profile tab is where the
      // operator names and reviews it before any publish.
      if (result.template_id) {
        navigate(`/${slug}/runner/loops/${result.template_id}/profile`);
      }
    },
    onError: (err) => {
      setPreview(null);
      setError(
        describeImportError(err, t("loopTemplates.sharing.importFailed")),
      );
    },
  });

  async function handleFile(file: File | undefined) {
    setPreview(null);
    setError(null);
    if (!file) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      // Never spend a round-trip on a file that is not even JSON.
      setError(t("loopTemplates.sharing.unparseable"));
      return;
    }
    setBundle(parsed);
    runImport.mutate({ payload: parsed, dryRun: true });
  }

  if (detail.isLoading) {
    return (
      <Skeleton
        className="h-64 w-full"
        data-testid="loop-template-sharing-loading"
      />
    );
  }

  const leakFindings = lint.data ?? [];

  return (
    <div
      className="flex max-w-[56rem] flex-col gap-[32px]"
      data-testid="loop-template-sharing-tab"
    >
      <section className="flex flex-col gap-[12px]">
        <h2 className={SECTION_HEADING}>
          {t("loopTemplates.sharing.exportTitle")}
        </h2>

        <p
          data-testid="loop-template-sharing-warning"
          className="flex items-start gap-[10px] text-body text-ink-2"
        >
          <Lamp kind="waiting" className="mt-[5px]" />
          {t("loopTemplates.sharing.repoFactsWarning")}
        </p>

        {leakFindings.length > 0 && (
          <ul
            role="list"
            className="grid border-t border-border"
            data-testid="loop-template-sharing-findings"
          >
            {leakFindings.map((finding, index) => (
              <li
                key={`${finding.code}-${finding.match}-${finding.line}`}
                data-testid={`sharing-leak-finding-${index}`}
                className="grid gap-[2px] border-b border-border py-[8px] text-small"
              >
                <span className="flex flex-wrap items-baseline gap-x-[10px]">
                  <code className="font-mono text-foreground">{finding.match}</code>
                  <span className="text-ink-2">
                    {t("loopTemplates.sharing.findingLine", {
                      line: finding.line,
                    })}
                  </span>
                </span>
                {/* Server copy, relayed verbatim: the lint codes are backend
                    vocabulary and translating them here would drift. */}
                <p className="text-ink-2">{finding.hint}</p>
              </li>
            ))}
          </ul>
        )}

        <div>
          <ExportButton
            data-testid="loop-template-sharing-export"
            data-export-endpoint={exportEndpoint(slug, templateRef)}
            data-export-filename={exportFilename(detail.data?.slug)}
            endpoint={exportEndpoint(slug, templateRef)}
            defaultFilename={exportFilename(detail.data?.slug)}
            entityLabel={t("export.entity.loopTemplate")}
          />
        </div>
      </section>

      {isAdmin && (
        <section
          className="flex flex-col gap-[12px]"
          data-testid="loop-template-sharing-import"
        >
          <h2 className={SECTION_HEADING}>
            {t("loopTemplates.sharing.importTitle")}
          </h2>
          <p className="max-w-[70ch] text-small text-ink-2">
            {t("loopTemplates.sharing.importHint")}
          </p>

          {/* Real button affordance (devops UX round 2 #6) driving a hidden
              file input — same pattern as FileUploadButton. */}
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="loop-template-sharing-choose-file"
              onClick={() => fileInput.current?.click()}
            >
              <Upload aria-hidden="true" />
              {t("loopTemplates.sharing.chooseFile")}
            </Button>
          </div>
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            data-testid="loop-template-sharing-file"
            aria-label={t("loopTemplates.sharing.fileLabel")}
            className="hidden"
            onChange={(event) => {
              void handleFile(event.target.files?.[0]);
              // Reset so re-choosing the same file re-fires change.
              event.target.value = "";
            }}
          />

          {preview && (
            <div
              className="grid justify-items-start gap-[10px] border-y border-border py-[12px] text-small"
              data-testid="loop-template-sharing-preview"
            >
              <p data-testid="loop-template-sharing-preview-action" className="text-body text-foreground">
                {t(`loopTemplates.sharing.action.${preview.action}`, {
                  slug: preview.slug,
                })}
              </p>

              {preview.diff_summary.length > 0 && (
                <p
                  className="text-ink-2"
                  data-testid="loop-template-sharing-preview-diff"
                >
                  {t("loopTemplates.sharing.diffSummary", {
                    fields: preview.diff_summary.join(", "),
                  })}
                </p>
              )}

              {preview.leak_findings.length > 0 && (
                <ul role="list" className="grid gap-[4px]">
                  {preview.leak_findings.map((finding, index) => (
                    <li
                      key={`${finding.code}-${finding.match}-${finding.line}`}
                      data-testid={`sharing-preview-leak-${index}`}
                      className="flex items-baseline gap-[8px] text-ink-2"
                    >
                      <Lamp kind="waiting" className="self-center" />
                      <span>
                        <code className="font-mono text-foreground">{finding.match}</code>{" "}
                        {finding.hint}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {preview.findings.length > 0 && (
                <ul
                  role="list"
                  className="grid gap-[4px] text-failure"
                  data-testid="loop-template-sharing-preview-blocking"
                >
                  {preview.findings.map((finding) => (
                    <li
                      key={`${finding.code}-${finding.field}`}
                      className="flex items-baseline gap-[8px]"
                    >
                      <Lamp kind="failure" className="self-center" />
                      <span>
                        <code className="font-data">{finding.field}</code>{" "}
                        {finding.message}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              <Button
                type="button"
                size="sm"
                data-testid="loop-template-sharing-confirm"
                disabled={runImport.isPending || preview.findings.length > 0}
                onClick={() =>
                  runImport.mutate({ payload: bundle, dryRun: false })
                }
              >
                {t("loopTemplates.sharing.confirm")}
              </Button>
            </div>
          )}

          {error && (
            <p
              className="flex items-start gap-[8px] text-body text-failure"
              data-testid="loop-template-sharing-error"
            >
              <Lamp kind="failure" className="mt-[5px]" />
              <span className="min-w-0 break-words">{error}</span>
            </p>
          )}
        </section>
      )}
    </div>
  );
}

function exportEndpoint(slug: string, templateRef: string) {
  return `/workspaces/${slug}/loop-templates/${encodeURIComponent(templateRef)}/export`;
}

/** Mirrors the backend's Content-Disposition attachment name exactly. */
function exportFilename(templateSlug: string | undefined) {
  return `${templateSlug ?? "loop-template"}.loop-template.json`;
}

/**
 * The server's own words where it has them.
 *
 * A 400 envelope guard and a 403 both carry a plain string `detail`; a 422
 * carries the validator findings array, which reads best as its dotted
 * fields. Anything else falls back to the generic message.
 */
function describeImportError(err: unknown, fallback: string): string {
  if (!isApiError(err)) return fallback;

  const findings = findingsFrom(err.detail);
  if (findings.length > 0) {
    return findings.map((f) => `${f.field}: ${f.message}`).join("; ");
  }
  return typeof err.detail === "string" ? err.detail : fallback;
}
