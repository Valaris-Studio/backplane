// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";
import ptBr from "@/i18n/locales/pt-BR.json";
import { SUPPORTED_LANGUAGES } from "@/i18n/supported-languages";
import { exportDocumentation } from "../agent-export";
import { getDocumentationCopy } from "../content";
import { DOC_SECTIONS } from "../routes";
import { DocumentationSectionTranslationProvider } from "../section-localization";
import { getDocumentationSourceStrings, resolveDocumentationSection } from "../section-registry";

vi.mock("@/hooks/use-reduced-motion", () => ({ useReducedMotion: () => true }));
vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => true }));

describe("current product guides", () => {
  it("retains the 15 intentional preview screenshot placeholders in every locale", () => {
    for (const locale of SUPPORTED_LANGUAGES) {
      let screenshotFrames = 0;
      for (const { slug } of DOC_SECTIONS) {
        const resolved = resolveDocumentationSection(locale, slug)!;
        const Component = resolved.Component;
        const html = renderToStaticMarkup(
          <MemoryRouter>
            <DocumentationSectionTranslationProvider translations={resolved.translations}>
              <Component />
            </DocumentationSectionTranslationProvider>
          </MemoryRouter>,
        );

        screenshotFrames += (html.match(/data-screenshot-frame=/g) ?? []).length;
      }
      expect(screenshotFrames, locale).toBe(15);
    }
  });

  it("exports the preview placeholders and supported runner providers in every locale", async () => {
    const corpus = await exportDocumentation();
    for (const locale of SUPPORTED_LANGUAGES) {
      let screenshotMarkers = 0;
      const placeholder = getDocumentationCopy(locale).shell.screenshotPlaceholder;
      for (const section of corpus.locales[locale]!) {
        expect(section.status, `${locale}:${section.slug}`).toBe(
          locale === "en" ? "source" : "translated",
        );
        screenshotMarkers += section.markdown.split(placeholder).length - 1;
      }
      expect(screenshotMarkers, locale).toBe(15);
      for (const slug of ["what-backplane-is", "what-it-is-not", "quick-tour"]) {
        const guide = corpus.locales[locale]!.find((section) => section.slug === slug)!;
        expect(guide.markdown, `${locale}:${slug}`).toContain("Claude Code");
        expect(guide.markdown, `${locale}:${slug}`).toContain("Codex CLI");
      }
    }
  }, 30000);
});

describe.each(SUPPORTED_LANGUAGES)("%s navigation in product guides", locale => {
  const ui = { en, es, "pt-BR": ptBr }[locale];
  function guide(slug: string) {
    const { translations } = resolveDocumentationSection(locale, slug)!;
    return getDocumentationSourceStrings(slug).map(source => translations[source] ?? source).join(" ");
  }

  it("distinguishes the first workspace from the add button beside the directory", () => {
    const home = guide("creating-your-first-workspace");
    expect(home).toContain(ui.workspaces.newWorkspace);
    expect(home).toContain(ui.workspaces.createWorkspace);
    expect(home).toContain(ui.resolution.title);
  });

  it("identifies the global and workspace entry points and the compact question chooser", () => {
    const notes = guide("notes");
    expect(notes).toContain(ui.resolution.allWorkspaces);
    expect(notes).toContain(ui.resolutionPanels.choose);
  });

  it("locates password changes under the account menu", () => {
    const auth = guide("api-authentication-modes");
    expect(auth).toContain(ui.a11y.account.menu);
    expect(auth).toContain(ui.auth.changePassword);
  });

  it("keeps global routes outside the workspace slug rule", () => {
    for (const section of ["quick-tour", "workspaces-boards-columns-cards"]) {
      expect.soft(guide(section)).toContain(ui.resolution.title);
    }
    const usage = ui.ui.tooltips.workspace.create.slug.rows.find(row => row.value.includes("/{slug}/..."));
    expect(usage?.value).not.toMatch(/every route|cada ruta|todas as rotas/i);
  });
});
