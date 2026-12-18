// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Download } from "lucide-react";
import { useDocsBasePath } from "@/pages/documentation/use-docs-base-path";
import { RUNNER_RELEASE, runnerArtifactUrl, runnerChecksumsUrl } from "@/lib/runner-release";

const TEXT_LINK =
  "inline-flex min-h-[30px] items-center gap-[6px] rounded-sm font-semibold text-foreground underline decoration-control decoration-1 underline-offset-4 hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-[44px]";

// Hosted-instance operators reach the launch commands without ever being told
// where the binary comes from. This is the missing step zero: direct downloads
// for the pinned release, the checksum file, and the guided walkthrough. Shared
// by the creation wizard's launch step and the existing-runner launch panel.
export function GetRunnerBlock() {
  const { t } = useTranslation();
  const docsBasePath = useDocsBasePath();

  return (
    <section className="grid gap-[8px]" data-testid="get-runner-block">
      <h3 className="text-body font-semibold text-foreground">
        {t("runner.getRunner.title", { version: RUNNER_RELEASE.version })}
      </h3>
      <ul role="list" className="grid gap-x-[18px] sm:grid-cols-3">
        {RUNNER_RELEASE.artifacts.map((artifact) => (
          <li key={artifact.filename}>
            <a
              href={runnerArtifactUrl(artifact)}
              className={`${TEXT_LINK} text-small`}
              data-testid={`get-runner-link-${artifact.filename}`}
            >
              <Download aria-hidden="true" className="size-[14px] text-ink-2" />
              {artifact.os} {artifact.arch}
            </a>
          </li>
        ))}
      </ul>
      <p className="text-small text-ink-2">
        {t("runner.getRunner.checksumHint")}{" "}
        <a
          href={runnerChecksumsUrl()}
          className={`${TEXT_LINK} font-data font-normal`}
          data-testid="get-runner-checksums"
        >
          SHA256SUMS
        </a>
      </p>
      <p className="text-small text-ink-2">{t("runner.getRunner.windowsCaveat")}</p>
      <p className="text-small">
        <Link
          to={`${docsBasePath}/your-first-pipeline-run`}
          className={TEXT_LINK}
          data-testid="get-runner-docs-link"
        >
          {t("runner.getRunner.docsLink")}
        </Link>
      </p>
    </section>
  );
}
