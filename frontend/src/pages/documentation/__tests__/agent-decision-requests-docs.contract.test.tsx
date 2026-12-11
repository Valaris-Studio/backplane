// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// A person's agent asking someone for a decision, as the Notes chapter explains
// it next to the request a person sends from the editor.

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { SUPPORTED_LANGUAGES, type SupportedLanguage } from "@/i18n/supported-languages";
import { DocumentationSectionTranslationProvider } from "../section-localization";
import { resolveDocumentationSection } from "../section-registry";

vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => true }));
vi.mock("@/hooks/use-reduced-motion", () => ({ useReducedMotion: () => true }));

const SLUG = "notes";
const ANCHOR = "ask-through-your-agent";
const PROMPT = "Ask Sebastián to review this card and decide whether we continue.";
const CONNECTION_PERMISSIONS = "../documentation/enable-the-remote-mcp#what-a-connection-can-do";

function renderBlock(locale: SupportedLanguage) {
  const resolved = resolveDocumentationSection(locale, SLUG);
  if (!resolved) throw new Error(`Missing documentation section: ${locale}:${SLUG}`);
  const Component = resolved.Component;
  const { container } = render(
    <MemoryRouter initialEntries={[`/documentation/${SLUG}`]}>
      <DocumentationSectionTranslationProvider translations={resolved.translations}>
        <Component />
      </DocumentationSectionTranslationProvider>
    </MemoryRouter>,
  );
  const heading = container.querySelector(`h2#${ANCHOR}`);
  expect(heading, `Stable documentation anchor #${ANCHOR}`).not.toBeNull();
  const nodes: Element[] = [];
  for (let node = heading?.nextElementSibling; node && node.tagName !== "H2"; node = node.nextElementSibling) {
    nodes.push(node);
  }
  return {
    status: resolved.status,
    text: [heading!, ...nodes].map((node) => node.textContent ?? "").join(" ").replace(/\s+/g, " "),
    code: nodes.flatMap((node) => [...node.querySelectorAll("pre code")].map((code) => code.textContent ?? "")),
    inlineCode: nodes.flatMap((node) => [...node.querySelectorAll(":not(pre) > code")].map((code) => code.textContent)),
    links: nodes.flatMap((node) => [...node.querySelectorAll("a[href]")].map((link) => link.getAttribute("href"))),
  };
}

afterEach(cleanup);

describe.each(SUPPORTED_LANGUAGES)("%s: asking for a decision through your agent", (locale) => {
  it("gives the reader a prompt to copy, unchanged in every language", () => {
    expect(renderBlock(locale).code).toContain(PROMPT);
  });

  it("names the permission and the read-only one exactly, and links to what a connection can do", () => {
    const { inlineCode, links } = renderBlock(locale);
    expect(inlineCode).toEqual(expect.arrayContaining(["decisions:request", "resolution:read", "client_request_id"]));
    expect(links).toContain(CONNECTION_PERMISSIONS);
  });

  it("is translated and has no em or en dashes", () => {
    const { status, text } = renderBlock(locale);
    expect(status).toBe(locale === "en" ? "source" : "translated");
    expect(text).not.toMatch(/[—–]/);
  });
});

it("says the request goes as the person, who answers it, that an agent may ask its own person, and what a retry does", () => {
  const { text } = renderBlock("en");
  expect(text).toMatch(/in one call, without a confirmation in Backplane/);
  expect(text).toMatch(/your personal API key/);
  expect(text).toMatch(/sends the request as you and records that your agent sent it and through which key or connection/);
  expect(text).toMatch(/Your agent may also ask you/);
  expect(text).toMatch(/Only the person asked can answer, signed in to Backplane: no API key or connection answers, declines or closes a request/);
  expect(text).toMatch(/approves nothing and starts no work/);
  expect(text).toMatch(
    /The person asked sees that too: the request shows that your agent asked and the name of the API key or connection it used/,
  );
  expect(text).toMatch(
    /Over a remote connection every request carries a client_request_id, so a retry returns the same request and the person is notified once/,
  );
  expect(text).toMatch(
    /With a personal API key, the same open question to the same person about the same source is never sent twice, and sending client_request_id keeps a retry from asking again after the request was answered/,
  );
  expect(text).toMatch(/only about cards, and notes on a card, of the boards it reaches/);
  expect(text).toMatch(/where your role only lets you read, your agent can read your requests but cannot send one/);
  expect(text).toMatch(/resolution:read alone keeps reading your Resolution center without decision requests/);
  expect(text).toMatch(/Connected agents in the account menu, with Edit access/);
});
