# Third-party licenses

Backplane's own licensing is described in [`LICENSES.md`](LICENSES.md). This file
covers **dependencies**, and in particular the one dependency that is *not*
OSI-approved.

Authoritative, machine-readable inventories are generated from the lockfiles
rather than maintained by hand:

```bash
# Frontend (pnpm)
(cd frontend && pnpm licenses list)

# Backend / MCP server (Python)
pip install pip-licenses && pip-licenses --format=markdown

# Runner (Go)
go install github.com/google/go-licenses@latest && go-licenses report ./runner/...

# Companion (Go module, from companion/)
(cd companion && go-licenses report ./...)

# Companion desktop webview (pnpm) and Rust shell (each crate's declared `license`)
(cd companion/desktop && pnpm licenses list --prod)
(cd companion/desktop/src-tauri && cargo metadata --format-version 1)
```

Built companion artifacts do not rely on these commands: their builders write
the notices themselves (see "Companion and Beacon" below).

## ⚠ Non-OSI dependency: GSAP

| | |
|---|---|
| Package | `gsap` (frontend) |
| License | **GSAP Standard License** — <https://gsap.com/standard-license> |
| OSI-approved | **No** |
| Redistributable | Yes — free for all users under the Standard License |
| Terms last checked | 2026-09-04 against <https://gsap.com/pricing> and the license page (vendor marks the license "last modified 2025-05-30") |

**This is a deliberate, documented exception.** GSAP drives Backplane's motion
design, which is a substantive part of the product's feel, so it is not being
swapped out for a permissive alternative.

**Current terms (not legal advice — the official pages are authoritative):**
since Webflow acquired GSAP, GSAP is 100% free for all users, including
commercial projects and the plugins that used to be members-only. The Standard
License's only use-based exclusion is building a no-code visual animation tool
that competes with Webflow's animation builder; it also forbids
reverse-engineering GSAP into such a tool and removing GSAP's proprietary
notices. Backplane is a project-management platform, not such a tool.

**What this means for you:**

- **Self-hosting / evaluating Backplane:** nothing to do. The Standard
  License permits the use Backplane makes of it at no charge.
- **Corporate license scanners** frequently flag GSAP because it is not
  OSI-approved. That flag is expected and is not a licensing defect in
  Backplane. Review the GSAP Standard License against your own policy.
- **Redistributing a modified Backplane:** anyone running your derivative
  takes GSAP under the same Standard License directly from Webflow; keep
  GSAP's copyright notices intact. If its terms conflict with your policy,
  see "Building without GSAP" below.

### Building without GSAP

GSAP is not funnelled through one module. 15 non-test files import from `gsap`
directly: `frontend/src/lib/animations.ts` holds the shared presets, and 14
components and pages call GSAP themselves (Dashboard, BoardView, KanbanCard,
KanbanColumn, dialog, sheet, EmptyState, count-up, OnboardingRail,
ConnectAgentCallout, NoteList, NotificationBell, DwellBars, SkillsGuidePanel).

Removing GSAP is therefore a migration across all of those files to the
MIT-licensed [`motion`](https://motion.dev) package (already a dependency),
not a one-file swap. Every animation already short-circuits under
`prefers-reduced-motion`, which gives a no-animation code path that the test
suite exercises, but it does not remove the import. The count above is pinned
by `backend/tests/test_third_party_licenses_gsap.py` against the tree, so it
cannot drift again.

## Everything else

All other dependencies are under standard permissive or weak-copyleft licenses
(MIT, BSD-2/3-Clause, Apache-2.0, ISC, PSF, MPL-2.0). Notable stacks:

| Area | Principal dependencies | Typical license |
|---|---|---|
| Backend | FastAPI, Starlette, SQLAlchemy, Alembic, Pydantic, asyncpg, uvicorn, gunicorn, httpx, cryptography, githubkit | MIT / BSD-3-Clause / Apache-2.0 |
| Google client libs | `google-auth`, `google-cloud-storage` | Apache-2.0 |
| Frontend | React, React Router, TanStack Query, Radix UI, dnd-kit, TipTap, XYFlow, Recharts, Tailwind CSS, lucide-react, i18next, axios, motion | MIT |
| Syntax / markdown | highlight.js, markdown-it, react-markdown, remark-gfm, mermaid | BSD-3-Clause / MIT |
| Runner (Go) | OpenTelemetry SDK + OTLP exporters, `gopkg.in/yaml.v3`, `nhooyr.io/websocket` | Apache-2.0 / MIT |
| Companion (Go) | Beacon `pkg/asymptoteobserve`, OpenTelemetry Collector `pdata`, `go-keyring`, `go-toml`, `flock`, `golang.org/x/*` | MIT / Apache-2.0 / BSD-3-Clause |
| Companion desktop | Tauri and its plugins, tokio, hyper, serde (Rust); React, motion, `@tauri-apps/api` (webview) | MIT / Apache-2.0 |

Run the generator commands above for exact, version-pinned results; treat this
table as orientation, not as a legal inventory.

## Companion and Beacon

[Beacon](https://github.com/Asymptote-Labs/agent-beacon) is MIT-licensed,
Copyright (c) 2026 Asymptote Labs. Its license text is in
[`companion/third_party/beacon-LICENSE`](companion/third_party/beacon-LICENSE).

- **Source tree.** No Beacon source is vendored. `companion/go.mod` pins
  Beacon's `pkg/asymptoteobserve` module, and `companion/beacon-source.json`
  pins the Beacon archive (commit and SHA-256) that the builders download,
  verify and compile without patches.
- **Built bundles** (`companion/scripts/build_bundle.py`) ship `LICENSES/`
  (the companion's and Beacon's MIT texts and every other license or notice
  file), `THIRD_PARTY_NOTICES.txt` (every Go module linked into each binary,
  with its license text) and `manifest.json` (versions, checksums, licenses).
- **The desktop app** (`companion/scripts/build_desktop.py`) ships the same
  notices, and its `THIRD_PARTY_NOTICES.txt` also covers the Rust crates and
  production npm packages it is built from.

Both builders fail closed when a license is missing, unrecognized or outside
the allowlist. `companion/README.md` ("Bundles") documents the layout and the
checks. This source tree does not contain a built artifact.

## Vendored model price tables

Agent-session cost estimates are computed from two pinned price snapshots in
`backend/app/pricing/data/`, trimmed to token rates for the providers the
supported agents use. Both are MIT-licensed; each license text sits next to its
data, and `manifest.json` records the upstream commit or fetch date and a
SHA-256 of the trimmed file. Refresh them with
`python -m scripts.refresh_price_tables` from `backend/`.

| Data | Upstream | License |
|---|---|---|
| `litellm_prices.json` | [BerriAI/litellm](https://github.com/BerriAI/litellm) `model_prices_and_context_window.json` | MIT, Copyright (c) 2023 Berri AI (`LICENSE-litellm`) |
| `models_dev_prices.json` | [models.dev](https://models.dev) `api.json` | MIT, Copyright (c) 2025 models.dev (`LICENSE-models.dev`) |

## Office document previews

Spreadsheet previews use SheetJS Community Edition `xlsx` 0.20.3 from the
[official SheetJS distribution](https://docs.sheetjs.com/docs/getting-started/installation/nodejs/),
under Apache-2.0. The npm registry's `xlsx` package remains at an older release;
`frontend/package.json` pins the official versioned tarball, and both pnpm
lockfiles record its integrity digest and preserve the included Apache license.

DOCX previews use Mammoth (BSD-2-Clause) and its XML parser `@xmldom/xmldom`
(MIT). Converted HTML is sanitized with DOMPurify (dual-licensed under
Apache-2.0 OR MPL-2.0). Their license texts ship with their respective packages.
