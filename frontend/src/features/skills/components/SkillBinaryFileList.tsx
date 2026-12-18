// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Button, buttonVariants } from "@/components/ui/button";
import { formatBytes } from "@/lib/format";
import type { SkillBinaryFile } from "@/types/skill";

interface SkillBinaryFileListProps {
  files: SkillBinaryFile[];
  /** Offers each file as a download from the URL this returns. */
  downloadUrlFor?: (file: SkillBinaryFile) => string;
  /** Offers a remove button on each file. */
  onRemove?: (file: SkillBinaryFile) => void;
}

/** The binary files of a skill bundle: path and size, never content. */
export function SkillBinaryFileList({
  files,
  downloadUrlFor,
  onRemove,
}: SkillBinaryFileListProps) {
  const { t } = useTranslation();
  const titleId = useId();

  if (files.length === 0) return null;

  return (
    <section className="space-y-2">
      <h3 id={titleId} className="text-body font-medium text-foreground">
        {t("skills.binary.title")}
      </h3>
      <ul aria-labelledby={titleId} className="divide-y divide-border/60">
        {files.map((file) => (
          <li
            key={file.path}
            className="flex flex-wrap items-center gap-2 py-1.5 text-body"
          >
            <code className="break-all font-mono text-xs text-foreground">
              {file.path}
            </code>
            <span className="text-xs text-muted-foreground">
              {formatBytes(file.size)}
            </span>
            <div className="ml-auto flex items-center gap-2">
              {downloadUrlFor && (
                <a
                  href={downloadUrlFor(file)}
                  download
                  aria-label={t("skills.binary.downloadLabel", {
                    path: file.path,
                  })}
                  className={buttonVariants({ variant: "ghost", size: "sm" })}
                >
                  {t("skills.binary.download")}
                </a>
              )}
              {onRemove && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-muted-foreground"
                  aria-label={t("skills.binary.removeLabel", {
                    path: file.path,
                  })}
                  onClick={() => onRemove(file)}
                >
                  {t("skills.binary.remove")}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
