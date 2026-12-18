// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import { ValidationSummary } from "../ValidationSummary";

describe("ValidationSummary", () => {
  it("renders nothing when there are no findings", () => {
    const { container } = renderWithProviders(<ValidationSummary errors={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders blocking errors in the destructive (error) box", () => {
    renderWithProviders(
      <ValidationSummary
        errors={[
          {
            code: "duplicate_step_name",
            field: "stages[0]",
            message: "raw English should not render",
            params: { step: "build", role: "implementer" },
          },
        ]}
      />,
    );
    expect(screen.getByTestId("validation-summary")).toBeInTheDocument();
    expect(screen.queryByTestId("validation-warnings")).not.toBeInTheDocument();
    expect(
      screen.getByText("Step build is not unique within role implementer."),
    ).toBeInTheDocument();
    expect(screen.queryByText("raw English should not render")).not.toBeInTheDocument();
  });

  it("renders warnings in a separate amber box, not the error box", () => {
    renderWithProviders(
      <ValidationSummary
        errors={[
          {
            code: "context_source_declared_but_unreferenced",
            field: "implementer.implement: deps",
            message: "declared but unreferenced",
            params: { alias: "deps" },
            severity: "warning",
          },
        ]}
      />,
    );
    expect(screen.getByTestId("validation-warnings")).toBeInTheDocument();
    expect(screen.queryByTestId("validation-summary")).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "Context source deps is declared but not referenced by the prompt.",
      ),
    ).toBeInTheDocument();
  });

  it("splits mixed findings into both boxes", () => {
    renderWithProviders(
      <ValidationSummary
        errors={[
          { code: "e", field: "f", message: "hard error" },
          {
            code: "w",
            field: "g",
            message: "soft warning",
            severity: "warning",
          },
        ]}
      />,
    );
    expect(screen.getByTestId("validation-summary")).toBeInTheDocument();
    expect(screen.getByTestId("validation-warnings")).toBeInTheDocument();
  });

  it("says the state with a lamp and a word: waiting for warnings, failure for errors", () => {
    renderWithProviders(
      <ValidationSummary
        errors={[
          { code: "e", field: "f", message: "hard", severity: "error" },
          { code: "w", field: "g", message: "soft", severity: "warning" },
        ]}
      />,
    );
    const warnings = screen.getByTestId("validation-warnings");
    const errors = screen.getByTestId("validation-summary");
    expect(warnings.querySelector('[data-status="waiting"]')).toHaveTextContent("Wiring warnings");
    expect(errors.querySelector('[data-status="failure"]')).toHaveTextContent("Validation errors");
    // Tokens flip with the theme; a raw palette class does not.
    expect(warnings.innerHTML).not.toMatch(/amber-\d|red-\d/);
  });

  it("shows each finding's field as code next to its message", () => {
    renderWithProviders(
      <ValidationSummary
        errors={[{ code: "e", field: "stages[0].role", message: "hard" }]}
      />,
    );
    expect(screen.getByText("stages[0].role").tagName).toBe("CODE");
  });
});
