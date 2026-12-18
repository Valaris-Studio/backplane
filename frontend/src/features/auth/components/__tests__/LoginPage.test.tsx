// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";
import { Route, Routes } from "react-router-dom";
import i18n from "@/i18n/config";
import {
  renderWithProviders,
  screen,
  userEvent,
  waitFor,
  within,
} from "@/test/test-utils";
import { LoginPage } from "../LoginPage";
import { returnedFromSignInTo } from "../../redirect-to-login";
import { api } from "@/lib/api";
import { ApiError } from "@/lib/api-error";

vi.mock("@/hooks/use-reduced-motion", () => ({
  useReducedMotion: () => true,
}));

function mockModes(modes: Record<string, unknown>) {
  vi.spyOn(api, "get").mockResolvedValue({ data: modes } as never);
}

const PASSWORD_ONLY_MODES = {
  oidc_enabled: false,
  password_enabled: true,
  dev_mode: false,
  login_path: "/api/auth/oidc/login",
  logout_path: "/api/auth/oidc/logout",
};

function renderLoginRoute(initialEntry = "/login") {
  return renderWithProviders(
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<div>app-home</div>} />
      <Route path="/companion/pair" element={<div>pairing-page</div>} />
    </Routes>,
    { routerProps: { initialEntries: [initialEntry] } },
  );
}

async function fillCredentials(email: string, password: string) {
  await userEvent.type(screen.getByLabelText(/email/i), email);
  await userEvent.type(screen.getByLabelText(/^password$/i), password);
}

describe("LoginPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders a sign-in button pointing at the backend login route", async () => {
    mockModes({
      oidc_enabled: true,
      dev_mode: false,
      login_path: "/api/auth/oidc/login",
      logout_path: "/api/auth/oidc/logout",
    });

    renderWithProviders(<LoginPage />);

    const link = await screen.findByRole("link", { name: /sign in/i });
    // A plain href, not a fetch: the login leg is a browser redirect to the IdP.
    expect(link).toHaveAttribute("href", "/api/auth/oidc/login");
  });

  it("explains that sign-in is handled upstream when OIDC is disabled", async () => {
    mockModes({
      oidc_enabled: false,
      dev_mode: false,
      login_path: "/api/auth/oidc/login",
      logout_path: "/api/auth/oidc/logout",
    });

    renderWithProviders(<LoginPage />);

    await waitFor(() => {
      expect(
        screen.queryByRole("link", { name: /sign in/i }),
      ).not.toBeInTheDocument();
    });
    expect(await screen.findByRole("status")).toBeInTheDocument();
  });

  it("surfaces an opaque error code from the callback redirect", async () => {
    mockModes({
      oidc_enabled: true,
      dev_mode: false,
      login_path: "/api/auth/oidc/login",
      logout_path: "/api/auth/oidc/logout",
    });

    renderWithProviders(<LoginPage />, {
      routerProps: { initialEntries: ["/login?code=email_domain_not_allowed"] },
    });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /email_domain_not_allowed/i,
    );
  });

  it("does not render an error banner when no code is present", async () => {
    mockModes({
      oidc_enabled: true,
      dev_mode: false,
      login_path: "/api/auth/oidc/login",
      logout_path: "/api/auth/oidc/logout",
    });

    renderWithProviders(<LoginPage />);

    await screen.findByRole("link", { name: /sign in/i });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("renders the password form when password login is enabled", async () => {
    mockModes(PASSWORD_ONLY_MODES);

    renderWithProviders(<LoginPage />);

    expect(await screen.findByLabelText(/email/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^password$/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /sign in/i }),
    ).toBeInTheDocument();
    // Neither the OIDC link nor the upstream-proxy message belongs here.
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("does not render the password form when password login is disabled", async () => {
    mockModes({
      oidc_enabled: true,
      password_enabled: false,
      dev_mode: false,
      login_path: "/api/auth/oidc/login",
      logout_path: "/api/auth/oidc/logout",
    });

    renderWithProviders(<LoginPage />);

    await screen.findByRole("link", { name: /sign in/i });
    expect(screen.queryByLabelText(/^password$/i)).not.toBeInTheDocument();
  });

  it("renders the password form and the SSO link together when both are enabled", async () => {
    mockModes({
      oidc_enabled: true,
      password_enabled: true,
      dev_mode: false,
      login_path: "/api/auth/oidc/login",
      logout_path: "/api/auth/oidc/logout",
    });

    renderWithProviders(<LoginPage />);

    const link = await screen.findByRole("link", {
      name: /continue with sso/i,
    });
    expect(link).toHaveAttribute("href", "/api/auth/oidc/login");
    expect(screen.getByLabelText(/^password$/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /sign in/i }),
    ).toBeInTheDocument();
  });

  it("submits credentials and navigates into the app on success", async () => {
    mockModes(PASSWORD_ONLY_MODES);
    const post = vi.spyOn(api, "post").mockResolvedValue({
      data: { id: "u1", email: "admin@example.com" },
    } as never);

    renderLoginRoute();

    await screen.findByLabelText(/email/i);
    await fillCredentials("admin@example.com", "correct horse battery staple");
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => {
      expect(post).toHaveBeenCalledWith("/auth/login", {
        email: "admin@example.com",
        password: "correct horse battery staple",
      });
    });
    expect(await screen.findByText("app-home")).toBeInTheDocument();
  });

  it("returns to the page that asked for sign-in, with its code", async () => {
    mockModes(PASSWORD_ONLY_MODES);
    vi.spyOn(api, "post").mockResolvedValue({
      data: { id: "u1", email: "admin@example.com" },
    } as never);
    window.sessionStorage.setItem(
      "backplane.returnAfterSignIn",
      JSON.stringify({ path: "/companion/pair?code=BCDF-GHJK", savedAt: Date.now() }),
    );

    renderLoginRoute();

    await screen.findByLabelText(/email/i);
    await fillCredentials("admin@example.com", "correct horse battery staple");
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));

    expect(await screen.findByText("pairing-page")).toBeInTheDocument();
    expect(returnedFromSignInTo("/companion/pair")).toBe(true);
  });

  it("shows the uniform invalid-credentials error and stays on the page", async () => {
    mockModes(PASSWORD_ONLY_MODES);
    vi.spyOn(api, "post").mockRejectedValue(
      new ApiError("Invalid email or password", 401, {
        detail: "Invalid email or password",
      }),
    );

    renderLoginRoute();

    await screen.findByLabelText(/email/i);
    await fillCredentials("admin@example.com", "wrong password entirely");
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /invalid email or password/i,
    );
    expect(screen.queryByText("app-home")).not.toBeInTheDocument();
  });

  it("shows a generic failure message for non-credential errors", async () => {
    mockModes(PASSWORD_ONLY_MODES);
    vi.spyOn(api, "post").mockRejectedValue(new Error("network down"));

    renderLoginRoute();

    await screen.findByLabelText(/email/i);
    await fillCredentials("admin@example.com", "correct horse battery staple");
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /could not sign in/i,
    );
    expect(screen.queryByText("app-home")).not.toBeInTheDocument();
  });

  it("names the page in the browser tab", async () => {
    mockModes(PASSWORD_ONLY_MODES);

    renderWithProviders(<LoginPage />);

    await screen.findByLabelText(/email/i);
    expect(document.title).toBe("Sign in · Backplane");
  });

  it("shows the callback code as a machine value the person can quote", async () => {
    mockModes(PASSWORD_ONLY_MODES);

    renderLoginRoute("/login?code=email_domain_not_allowed");

    const alert = await screen.findByRole("alert");
    expect(
      within(alert).getByText("email_domain_not_allowed", { selector: "code" }),
    ).toBeInTheDocument();
  });

  // A sign-in link anyone can craft: only a code shaped like the backend's
  // (backend/app/routers/auth/oidc.py, _error_redirect) is repeated back.
  it.each([
    ["a sentence", "ERR-4471. Your account is locked. Call IT support and read them your password."],
    ["spaces", "account locked"],
    ["punctuation", "locked!"],
    ["65 characters", "a".repeat(65)],
    ["an empty value", ""],
  ])("says sign-in failed without repeating %s from the link", async (_label, code) => {
    mockModes(PASSWORD_ONLY_MODES);

    renderLoginRoute(`/login?code=${encodeURIComponent(code)}`);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "Sign-in did not complete. Try again, or ask your administrator for help.",
    );
    expect(within(alert).queryByText(/./, { selector: "code" })).not.toBeInTheDocument();
    if (code) expect(alert.textContent).not.toContain(code);
  });

  describe.each([
    {
      locale: "en",
      withCode: "Sign-in did not complete. Try again, or send this code to your administrator: email_domain_not_allowed",
      withoutCode: "Sign-in did not complete. Try again, or ask your administrator for help.",
    },
    {
      locale: "es",
      withCode: "No se pudo iniciar sesión. Inténtalo de nuevo o envía este código a quien administra Backplane: email_domain_not_allowed",
      withoutCode: "No se pudo iniciar sesión. Inténtalo de nuevo o pide ayuda a quien administra Backplane.",
    },
    {
      locale: "pt-BR",
      withCode: "Não foi possível entrar. Tente novamente ou envie este código para quem administra o Backplane: email_domain_not_allowed",
      withoutCode: "Não foi possível entrar. Tente novamente ou peça ajuda a quem administra o Backplane.",
    },
  ])("$locale sign-in failure notice", ({ locale, withCode, withoutCode }) => {
    afterEach(async () => {
      await i18n.changeLanguage("en");
    });

    it("asks to send a code only when it shows one", async () => {
      await i18n.changeLanguage(locale);
      mockModes(PASSWORD_ONLY_MODES);

      renderLoginRoute("/login?code=email_domain_not_allowed");

      expect((await screen.findByRole("alert")).textContent).toBe(withCode);
    });

    it("asks for no code when the link's code is not one Backplane sends", async () => {
      await i18n.changeLanguage(locale);
      mockModes(PASSWORD_ONLY_MODES);

      renderLoginRoute("/login?code=call%20555-0100");

      expect((await screen.findByRole("alert")).textContent).toBe(withoutCode);
    });
  });

  it("keeps the callback error banner alongside the password form", async () => {
    mockModes(PASSWORD_ONLY_MODES);

    renderLoginRoute("/login?code=email_domain_not_allowed");

    // Await the form (modes query) first: the banner renders synchronously.
    expect(await screen.findByLabelText(/^password$/i)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      /email_domain_not_allowed/i,
    );
  });
});
