<p align="center">
  <img src="frontend/public/brand/logo-light.png" alt="Backplane" width="96">
</p>

<h1 align="center">Backplane</h1>

<p align="center"><strong>Shared context for projects that outlive a coding session.</strong></p>
<p align="center">🏠 Self-hosted &nbsp; · &nbsp; 🔌 Bring your own agents &nbsp; · &nbsp; 🧭 Your methodology</p>

**Start every new coding session with an organized, coherent and updated context**

Backplane is a **shared workspace for your team and coding agents**. Keep tasks,
project definitions, notes, and decisions together, so the next person or agent
can pick up the work with the context behind it. **Shared skills** preserve how
your team works, ready to reuse across projects.

[🏠 Self-host Backplane](#self-hosting) · [🔌 Connect your agent](#connect-your-agent) ·
[🌐 Website, Cloud & support](https://getbackplane.ai)

[Your workshop](#your-workflow-belongs-here) · [Skills](#skills-share-the-how) · [Runner TUI](#the-runner-in-your-terminal) ·
[Screenshots](#a-closer-look) · [Documentation](#documentation) ·
[Report an issue](https://github.com/Valaris-Studio/backplane/issues/new/choose)

<p align="center">
  <a href="https://www.youtube.com/watch?v=TPGJFEQgFvc">
    <img src=".github/assets/readme/backplane-explainer.jpg" alt="Watch the Backplane explainer on YouTube: shared context for projects built with coding agents." width="720">
  </a>
</p>
<p align="center">
  <a href="https://www.youtube.com/watch?v=TPGJFEQgFvc"><strong>Watch: What is Backplane?</strong></a><br>
  <sub>Shared context for projects built with coding agents · Valaris.studio · YouTube</sub>
</p>

> [!NOTE]
> **Open Source Preview.** Start with [Self-hosting](#self-hosting) for an instance
> with password login. Bring your own agents whenever you're ready.
>
> APIs and workflows may evolve. **Runners are experimental**; review the
> [known limitations](#known-limitations) before planning a deployment.

With [Platform 0.1.4-preview.8](CHANGELOG.md#platform-v0.1.4-preview.8) your agent
can ask a person for a decision: say "Ask Sebastián to review this card and
decide whether we continue", and the request lands in his Resolution center,
marked as asked by your agent. He answers in Backplane and your agent reads
what he decided. It works with a personal API key through
[MCP server 0.10.4](https://pypi.org/project/backplane-mcp/0.10.4/) and over a
remote connection you allowed to ask for decisions.
[See the example](mcp-server/README.md#asking-a-person-to-decide).
Self-hosters enable scoped remote MCP connections over HTTPS with
the [Compose overlay](docker-compose.remote-mcp.yml).

Runner 0.8.11 setup generates `uvx backplane-mcp==0.10.1`. Existing custom
MCP configurations are preserved. After upgrading to a backend with the
[required skills routes](runner/README.md#release-compatibility), update an older
generated configuration by changing only its package argument to
`backplane-mcp==0.10.1` in `mcpServers.valaris.args` in the MCP JSON selected by
`llm.mcp_config_path`. Keep its command, environment, toolsets and allowlist.

Companion ships separately. The next beta reduces repeated scope reads and
transcript scans. The [desktop installation guide](companion/README.md#macos-desktop-preview)
links to the available signed macOS installer.

Companion and rich capture are disabled by default on self-hosted instances.
Device scope and capture level decide what is retained; sharing a selected
excerpt does not share the raw session. Upgrade the platform before the runner,
and keep required-context policies and budgets inactive until all participating
runners and rollback runtimes are compatible. See the
[upgrade notes](CHANGELOG.md#platform-v0.1.4-preview.1) before migrating.

## Your workflow belongs here

**A shared workshop. Your way of building.**

Think of Backplane as a **well-equipped garage for your projects**. The plans are
on the wall, the tools are within reach, and the work is ready for whoever walks
in next: you, a teammate, or your agent.

**Your team defines the method. Backplane gives it a shared home.** Keep the
what and when on your boards, the context in notes and resources, and the how
in [reusable skills](#skills-share-the-how).

There is **no prescribed project methodology**. Start from optional templates,
bring your own conventions, and choose how the tools work together. That freedom
takes some setup. You can also build a more guided experience on top of Backplane.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/workshop-dark.svg">
  <img src=".github/assets/readme/workshop-light.svg" alt="Workshop blueprint: plans, context, skills, and execution tools surround a shared workbench for people and agents; your methodology connects them" width="960">
</picture>

<p align="center"><strong>The workshop is ready. The way you build is yours.</strong><br>
<sub>A map of the tools, not a fixed sequence. Open full size: <a href=".github/assets/readme/workshop-light.svg">Light</a> / <a href=".github/assets/readme/workshop-dark.svg">Dark</a></sub></p>

## Three ways to use Backplane

<table>
  <tr>
    <td width="64" align="center"><img src=".github/assets/readme/organize.svg" alt="" width="40"></td>
    <td>
      <strong>Organize the work, keep the context</strong><br>
      Tasks, definitions, notes, and decisions give you and your team a shared place to plan, track progress, and preserve why a decision was made.<br>
      <em>Start here. Useful on its own, without an agent.</em>
    </td>
  </tr>
  <tr>
    <td width="64" align="center"><img src=".github/assets/readme/connect.svg" alt="" width="40"></td>
    <td>
      <strong>Let your agent join the project</strong><br>
      Connect through MCP to read and update boards, cards, and notes from the coding tools you already use.<br>
      <em>Your agent, your credentials. No runner required.</em>
    </td>
  </tr>
  <tr>
    <td width="64" align="center"><img src=".github/assets/readme/workflow.svg" alt="" width="40"></td>
    <td>
      <strong>Make delegated work observable</strong><br>
      Add optional runners for configured workflows. Choose roles, providers, budgets, and approval gates, then follow progress, results, and costs.<br>
      <em>Experimental. Configure the process around your team.</em>
    </td>
  </tr>
</table>

## Skills: share the how

**Boards, notes, and resources keep the what and when. Skills carry the how.**

Turn a useful method into a **shared, reusable skill**: your release checklist,
debugging approach, review standards, or team conventions. Keep it in your
workspace library and apply it to the project boards that need it.

- **📚 Build your team's playbook.** Author your own `SKILL.md` bundles or start
  from the built-in catalog or import a public GitHub skill. Search the library,
  review imported drafts, and publish or discard them. Your methodology stays yours.
- **🔗 Share across projects.** Reuse a skill across boards in your workspace.
  Each board can follow the **latest published version** or **pin a version**.
- **🌱 Improve as you learn.** Publish new versions as your methods evolve.
  Compare versions, restore an earlier version, or download a version as a ZIP
  with its binary and executable files intact. Review upstream changes before
  updating an imported skill. Workspace settings control who can publish.
  Runner agents can propose improvements; **humans review and approve publication**.
- **🔌 Put it to work.** MCP-connected agents can read skill files. Configured
  runners place board skills where Claude Code and Codex discover them. Open
  **How skills work** in the library for setup steps and prompts to copy.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/skills-dark.png">
  <img src=".github/assets/readme/skills-light.png" alt="Backplane Skills Library with a reusable board hygiene playbook, a release checklist, and published version history" width="1200">
</picture>

<p align="center"><strong>A good method should survive the session that discovered it.</strong><br>
<sub>Harborlight demo workspace · September 2026 · Open full size: <a href=".github/assets/readme/skills-light.png">Light</a> / <a href=".github/assets/readme/skills-dark.png">Dark</a></sub></p>

## Bring the agent you already use

**Your tools can change. Your project context can stay together.**

Backplane exposes boards, cards, notes, **skills**, and project context through **MCP**.
Choose a terminal, editor, or desktop assistant. Familiar clients with **local MCP
server support** include:

| Where you work | MCP clients |
|---|---|
| **⌨️ Terminal** | [Claude Code](https://code.claude.com/docs/en/mcp) · [Codex](https://developers.openai.com/codex/mcp/) · [Gemini CLI](https://geminicli.com/docs/tools/mcp-server/) · [GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers) · [OpenCode](https://opencode.ai/docs/mcp-servers/) |
| **🧑‍💻 Editor** | [Cursor](https://cursor.com/docs/mcp) · [GitHub Copilot in VS Code](https://code.visualstudio.com/docs/agent-customization/mcp-servers) · [Cline](https://docs.cline.bot/mcp/mcp-overview) · [Roo Code](https://docs.roocode.com/features/mcp/using-mcp-in-roo) |
| **💬 Desktop** | [Claude Desktop](https://modelcontextprotocol.io/docs/develop/connect-local-servers) |

Use **`backplane-mcp` over stdio** to connect a compatible MCP client,
including **your own agent**, to your instance.
**Streamable HTTP** is also available where the client supports it. Follow the
linked client documentation and our [MCP setup guide](mcp-server/README.md#configure);
configuration and available MCP features vary by client.

**[Connect your agent →](#connect-your-agent)**

> **⚙️ Want Backplane to run the work?** The optional runner currently executes
> **Claude Code and Codex CLI**. [Runners are experimental](#optional-runners)
> and are a separate setup from connecting an MCP client.

## A closer look

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/board-dark.png">
  <img src=".github/assets/readme/board-light.png" alt="Backplane's Tidewatch demo board, with tasks across Backlog, In Progress, In Review, Done, and Blocked" width="1200">
</picture>

<p align="center"><strong>See the project at a glance. Keep the details within reach.</strong><br>
<sub>Tidewatch demo project · Open full size: <a href=".github/assets/readme/board-light.png">Light</a> / <a href=".github/assets/readme/board-dark.png">Dark</a></sub></p>

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>📍 Give everyone the same starting point</strong><br><br>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/definition-dark.png">
        <img src=".github/assets/readme/definition-light.png" alt="Project definition showing scope, objectives, priorities, and exclusions" width="580">
      </picture><br>
      <strong>Scope, objectives, and boundaries</strong> stay alongside the work they guide.<br>
      <a href=".github/assets/readme/definition-light.png">Full size: light</a> · <a href=".github/assets/readme/definition-dark.png">dark</a>
    </td>
    <td width="50%" valign="top">
      <strong>🔎 Follow the work beyond its status</strong><br><br>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/card-dark.png">
        <img src=".github/assets/readme/card-light.png" alt="A task showing its description, priority, dependencies, participants, and linked pull request" width="580">
      </picture><br>
      Keep the <strong>description, dependencies, participants, and linked pull request</strong> together.<br>
      <a href=".github/assets/readme/card-light.png">Full size: light</a> · <a href=".github/assets/readme/card-dark.png">dark</a>
    </td>
  </tr>
</table>

<sub>Original captures of fictional demo projects, September 2026. Screenshots follow your light or dark theme.</sub>

**Want the full tour?** [Explore more product screens](https://getbackplane.ai/en/screens),
including notes, resources, approvals, skills, and activity views.

## The runner in your terminal

**🖥️ Plan in Backplane. Run with your own agents. See what happened.**

The optional **Backplane Runner** takes work from the platform, runs your configured
workflow in your repositories, and reports the results. The **terminal UI (TUI)**
guides setup; the console keeps execution visible.

- **Choose how to run.** Use pipeline assignments or board loops with
  **Claude Code or Codex CLI**, on your own machine and credentials.
- **Review before launch.** Choose the board, agent, model, and MCP configuration
  in the guided wizard. Review the settings and save a **reusable profile**.
- **Follow the work.** See assignments, execution stages, **reported costs**, and
  Git outcomes in the console. Runner forge support covers **GitHub and Gitea**.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/runner-setup-dark.webp">
  <img src=".github/assets/readme/runner-setup-light.webp" alt="Backplane runner terminal wizard reviewing the board, agent, model, MCP configuration, and profile before launch" width="1200">
</picture>

<p align="center"><strong>Your next run, ready to review before it starts.</strong><br>
<sub>Local demo TUI capture · August 2026 · Open full size: <a href=".github/assets/readme/runner-setup-light.webp">Light</a> / <a href=".github/assets/readme/runner-setup-dark.webp">Dark</a></sub></p>

<details>
<summary>🔎 See a demo execution: assignments, stages, costs, and Git activity</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/runner-work-dark.webp">
  <img src=".github/assets/readme/runner-work-light.webp" alt="Backplane runner console showing a local demo assignment, agent execution, reported cost, commit, and branch push" width="1200">
</picture>

**From a card to a recorded result.** The console shows the work as it moves
through the configured stages, including agent completion and Git activity.

<sub>Local demo executions captured August 25, 2026. Light and dark show separate
runs, so timestamps and reported costs differ. Open full size:
<a href=".github/assets/readme/runner-work-light.webp">Light</a> /
<a href=".github/assets/readme/runner-work-dark.webp">Dark</a>.</sub>

</details>

**Runners are experimental.** Start with the [runner setup guide](runner/README.md#quickstart)
and [provider guide](runner/docs/providers.md) for current requirements and configuration.

## Why I'm building Backplane

> When we founded [Valaris](https://valaris.studio), I kept coming back to two questions:
>
> - **How do we keep a team aligned** when everyone works with coding agents?
> - **How do we stay aware** of our projects' context and progress?
>
> Backplane started as our project management tool. It gradually became our shared
> context manager: the place we use every day to organize work, preserve decisions,
> and collaborate on our own projects and our customers' projects.
>
> Coding agents are awesome. But over longer projects, their sessions can start to
> look like **Swiss cheese**: useful work, with holes in the context between sessions,
> people, and tools. Those gaps accumulate unless someone actively takes care of them.
>
> **"Trust me bro" isn't enough for us.** We want to understand what's planned,
> when and how it should happen, and what happened before.
>
> And we want that information to be easy to share with both people and agents.
>
> Backplane gives us a durable place to keep that context and coordinate the work
> around it. We built it for ourselves, and we're opening it up because we think
> others might find it useful too.
>
> **[Sebastian](https://www.linkedin.com/in/sebastian-breit-foncillas-a79723124/), cofounder of [Valaris](https://valaris.studio)**

**Different sessions. One place to pick up the thread.**

```text
 session 01   session 02   session 03
      \           |           /
       +----------+----------+
                  |
            [ Backplane ]
          context that stays
```

## How it fits together

```mermaid
flowchart TB
    H["People"] <-->|Web app| B["Backplane<br/>Project context · Tasks · Skills"]
    A["Your coding agent"] <-->|MCP| B
    B -->|Configured work and context| R["Optional runners<br/>Experimental"]
    R -->|Progress, results, costs| B
    R --> G["Your repositories"]
```

**🧩 Bring the intelligence. Backplane keeps the work connected.**

- **People and agents share the same project record**, through the web app and MCP.
- **The platform owns the configuration**, scheduling, prompts, and authorization.
- **Optional runners execute that contract** and report progress, results, and costs.

Runners can work in **separate Git branches** and open pull requests. They execute
agent commands on their host; see [Known security posture](SECURITY.md#known-security-posture).

The runner currently supports **Claude Code and Codex CLI**, with **GitHub and Gitea**
for the pull-request lifecycle. Connecting through MCP **does not require a runner**.

<details>
<summary>Inside the repository</summary>

| Component | What it is |
|---|---|
| `backend/` | FastAPI + SQLAlchemy API: workspaces, boards, cards, executions, the scheduler that decides which runner gets which card |
| `frontend/` | React + Vite web app: boards, pipeline builder, runner console, live observer |
| `mcp-server/` | MCP server exposing the platform tool catalog to AI agents: on PyPI as [`backplane-mcp`](https://pypi.org/project/backplane-mcp/) ([README](mcp-server/README.md)) |
| `runner/` | The autonomous runner (Go): polls for work, drives the coding agent, pushes branches, opens PRs |
| `docs/` | References and historical design documents; follow each document's status notice |
| `scripts/` | Development, verification, and packaging scripts |

</details>

## Self-hosting

🏠 **Your infrastructure. Your project context.**

Run Backplane with **one Compose file**: Postgres, backend, and frontend.
**Local password login is enabled by default**, with no cloud dependency.

**You need:** Git, Docker with the Compose plugin, and OpenSSL (for the signing key). The first start builds the images, so it downloads dependencies once; no local Python, Node, or Go install is required.

> **☁️ Cloud & support:** Visit [getbackplane.ai](https://getbackplane.ai) for
> product information and the planned **Backplane Cloud** offering, including
> managed hosting, support, and guided onboarding. **Cloud is not yet available.**

> [!IMPORTANT]
> **Complete first-run setup before exposing this instance.** Keep the stack reachable only by you until you have created the first admin account. Then follow [SECURITY.md](SECURITY.md) before allowing other users or internet access.

**1. Configure and start**

```bash
git clone https://github.com/Valaris-Studio/backplane.git
cd backplane
cp .env.example .env
# in .env, fill in the two required secrets:
#   POSTGRES_PASSWORD: any strong value
#   OAUTH_STATE_SIGNING_KEY: generate with: openssl rand -hex 32
# browsing from another machine? also set BACKPLANE_URL=http://<host-ip>:8080
docker compose -f docker-compose.prod.yml up -d
```

<details>
<summary>Upgrading without breaking open browser tabs</summary>

The production Compose stack retains retired frontend assets in the `frontend-assets`
volume for seven days after replacement, up to the last five releases. A volume
mounted at `/var/lib/backplane/frontend` is detected automatically (a tmpfs there is
skipped, since it is memory); `RETAIN_ASSETS_TO_VOLUME` forces it on (`true`/`1`/`yes`)
or off (`false`/`0`/`no`). Cleanup runs when the frontend starts;
current assets are always available. Without the volume (e.g. Cloud Run), nginx
serves the same retired assets straight from the image's baked history. Preserve this volume during upgrades. HTML
revalidates on reload, while hashed assets remain immutable.

For the first upgrade from a version without this volume, preserve the running
image before rebuilding. The same procedure also carries history when moving to
an empty volume:

```bash
docker tag "$(docker compose -f docker-compose.prod.yml images -q frontend)" backplane-frontend:previous
PREVIOUS_FRONTEND_IMAGE=backplane-frontend:previous docker compose -f docker-compose.prod.yml build frontend
docker compose -f docker-compose.prod.yml up -d --no-build frontend
```

Image-based deployments can supply the same `PREVIOUS_FRONTEND_IMAGE` build argument
with the previously serving image's digest. They carry retired assets from the last
five releases (at most seven days old) in the replacement build; deploy the built image promptly. Later builds preserve
existing expiry dates. Serialize frontend deployments so each build uses the
currently serving predecessor. For a rollback, rebuild the selected source with
that same predecessor instead of switching traffic directly to an old image.

If a tab outlives the retained assets, or a page encounters another rendering error,
Backplane shows a recovery screen with a reload action and selectable error details.
Reload is always user-controlled: save or copy accessible unsaved work first.
Caught exceptions are logged in the browser console; reporting to your administrator
is manual. No external error collection service is enabled.

</details>

**2. Create your admin account**

Open **http://localhost:8080** or your `BACKPLANE_URL`.
The first-run screen creates your admin account; later visits use the normal login page.
To change the port, set both `BACKPLANE_HTTP_PORT=8090` and `BACKPLANE_URL=http://localhost:8090` in `.env`, then open that URL. For another machine or a TLS proxy, set `BACKPLANE_URL` to the exact URL your browser uses.

**The first start builds backend and frontend from source**, then runs database
migrations automatically. There are no published images for these two services
and no manual migration step. Allow a few minutes for the first build and startup.

<details>
<summary>🔎 Watch startup progress or troubleshoot a slow first boot</summary>

The frontend accepts traffic only after the backend reports healthy. Until then,
the page is unavailable while the stack finishes starting.

Follow the backend logs:

```bash
docker compose -f docker-compose.prod.yml logs -f backend
```

Check service status:

```bash
docker compose -f docker-compose.prod.yml ps
```

Services show **`(healthy)`** once ready. If the backend cycles between
`unhealthy` and `restarting`, inspect its logs for a migration or startup crash.

</details>

**3. Explore a populated workspace (optional)**

Seed the same demo workspace used in development. Pass the email of your
first-run account to give it **owner access** to the seeded workspace:

```bash
docker compose -f docker-compose.prod.yml exec -T backend python -m scripts.seed_demo --email you@example.com
```

> [!IMPORTANT]
> **Putting Backplane on the internet?** Follow [`SECURITY.md`](SECURITY.md) and
> **Securing a Self-Hosted Deployment** in the in-app documentation for TLS,
> proxies, and OIDC.

## Connect your agent

🔌 **Bring your agent into the same project context.**

Once your instance is running, connect an MCP-capable coding agent to read
context and work with **boards, cards, and notes**.

1. **Create an API key** from your account menu under **API Keys**.
2. **Connect your client** using the [MCP setup guide](mcp-server/README.md#configure).
   Configure `backplane-mcp` with your instance URL and API key.
3. **Start with the `default` toolset** for everyday project work.

The MCP server is available on [PyPI](https://pypi.org/project/backplane-mcp/)
and runs through **`uvx backplane-mcp`**. The setup guide covers credentials,
client configuration, and protecting remote HTTP connections.

**💡 Give your agent somewhere to start.** Once connected, try:

> Call `get_project_context` for this board, then read our selected card with
> `get_card(include_context=True)`. Summarize its scope, decisions and next work.
> Fetch any relevant governing notes or definitions listed as omitted before
> proceeding, and read the assigned skills.

> Show me the blocked cards and their dependencies.

> Record our decision in a project note so the next session can find it.

> Ask Sebastián to review this card and decide whether we continue.

That last one sends a decision request as you, in one call. Sebastián answers
it in his Resolution center, and your agent can read what he decided. See
[Asking a person to decide](mcp-server/README.md#asking-a-person-to-decide).

The card snapshot names its purpose, `bootstrap`, and includes a version 0
manifest of included and omitted records. Blocks distinguish instructions,
human-authored content and quoted agent work or evidence. Unknown authorship
remains unknown, including on legacy pinned notes. Read relevant omissions; the
snapshot is bounded and does not replace those follow-up reads.

Boards, definitions and notes provide useful context even when no session has
ever been captured. Use your own prompts and conventions. **The shared context
stays in Backplane** when you switch sessions or tools.

### Optional runners

[See the terminal UI and demo execution above ↑](#the-runner-in-your-terminal)

⚙️ **Ready to let agents pick up work?** Add a runner as a separate step.
**Runners are experimental.** You need a **coding-agent CLI on PATH** and
**forge credentials**.

Open **Runner → Runners → Create runner** to use the **Launch runner wizard**:

```text
Identity → Roles → Config → Launch
```

The wizard ends with the command that starts the binary. For the full guide, see
**Documentation → Getting Started → Registering a Runner** in the app, or
[`runner/README.md`](runner/README.md#quickstart).
The in-app guide is also available at `/documentation` without creating a workspace.

## Quickstart

🛠️ **Working on Backplane itself? Start here.**

This is the **local development setup**, with automatic authentication.
For an instance with password login, follow [Self-hosting](#self-hosting).

> [!WARNING]
> Development mode trusts request headers and signs you in automatically. Do not expose this stack to untrusted networks. For a shared instance, use [Self-hosting](#self-hosting).

**You need:** Docker + Compose, git, make, bash, and curl.
The stack runs in containers. Native Python, Node, pnpm, and Go installs are only
needed for [development outside Docker](CONTRIBUTING.md#dev-setup).
Optional `lsof` improves the health helpers' port checks.

**1. Start the stack in Terminal A**

```bash
# Terminal A
git clone https://github.com/Valaris-Studio/backplane.git
cd backplane
cp .env.example .env      # defaults work for local dev as-is
make dev                  # Postgres :5433 + backend :8000 + frontend :5173
```

`make dev` stays in the foreground and streams logs.
Wait for **`Application startup complete`** from the backend and **`VITE ready`**
from the frontend. Migrations run automatically, so first boot takes a little longer.

**2. Add sample work in Terminal B (optional)**

```bash
# Terminal B (optional)
cd backplane
make seed-demo            # a sample workspace + populated board
```

The demo gives you a **populated board to explore**. It is safe to re-run and
refuses to add demo data to an instance that already holds real work.
Use `FORCE=1` only if you intend to override that protection.

**3. Open the app**

- **App:** http://localhost:5173. You are automatically authenticated as
  `dev@valaris.dev`, with no signup flow.
- **Interactive API docs:** http://localhost:8000/api/docs (Swagger UI).

**Stop and resume:** `Ctrl+C` in Terminal A stops the stack. Your database stays
in a Docker volume, so `make dev` picks up where you left off.

> [!WARNING]
> **`make clean` deletes your database.** It runs `docker compose down -v` and
> also removes local `node_modules` and build output. Use it only when you want
> to throw everything away.

<details>
<summary>🧪 Check stack health and the development setup</summary>

- **`make doctor`** gives a one-shot health readout: container health, listening
  ports, endpoint probes, and migration head.
- **`make quickstart-gate`** verifies this Quickstart in a temporary copy, using
  disposable containers, volumes, and randomized ports. It needs Docker and
  can run while `make dev` is up.
- **[Native development and test commands](CONTRIBUTING.md#dev-setup)** cover
  working on individual components outside Docker.

**Use `make runner-test` for runner checks.** Bare Go tests inside this repository
can modify the live worktree.

> [!NOTE]
> **Before your first `make dev-runner`:** if `~/.claude.json` does not exist,
> run `touch ~/.claude.json`. Otherwise Docker creates a root-owned directory
> at that path instead of bind-mounting the file.

</details>

## Documentation

📚 **The full guide ships with the app.**

Open **`/documentation`** on your instance:
[self-hosted](http://localhost:8080/documentation) ·
[local development](http://localhost:5173/documentation).

It covers **core concepts, every pipeline field, operations, and architecture**,
plus a candid guide to current rough edges.

**Find the reference you need:**

| Looking for | Read |
|---|---|
| **Card details and decisions** | [Card tabs](http://localhost:8080/documentation/your-first-board-and-card#detail) and [decision requests](http://localhost:8080/documentation/notes#request-a-decision) on a default self-hosted instance |
| **Events** | [Event taxonomy](docs/events.md) |
| **Forge credentials** | [Accounts, tokens, scopes, and troubleshooting](docs/git-credentials.md) |
| **Agent and forge providers** | [Provider guide](runner/docs/providers.md) |
| **REST API** | [Schema](docs/api/openapi.json) · [API viewer source](docs/api/index.html); interactive Swagger UI is available at `/api/docs` on a development instance |
| **Development** | [Contribution policy, setup, architecture, and tests](CONTRIBUTING.md) |
| **Architecture history** | [Historical reference](docs/platform-source-of-truth.md); use in-app docs for current behavior |
| **Pipeline history** | [Historical design](docs/pipeline-config-reference.md); use in-app docs for current fields |

**Need the live API contract?** A running instance serves Swagger UI at
`/api/docs` in development and the machine-readable schema at `/api/openapi.json`.
The checked-in export may lag the live schema. Regenerate it with
`python scripts/export-openapi.py` while the backend venv is active.

## Known limitations

🚧 **Know what fits today and what still needs care.**

**Authentication works out of the box, but is still young.** It has less mileage
than the rest of the platform. Verify your first deployment carefully.

| Authentication today | Details |
|---|---|
| **Local login** | Email + password is on by default, with a first-run admin setup screen. No identity provider or fronting proxy is required. |
| **Login protection** | Failed logins are throttled per IP. Accounts lock after 5 consecutive failed attempts. |
| **Account management** | Workspace admins manage accounts. Password recovery requires an admin to set a temporary password. |
| **External authentication** | Generic OIDC (Keycloak, Authentik, Google, Entra, Okta), Google Cloud IAP, and explicit trusted-proxy mode are supported. Production refuses to start with no verifier. |
| **Not implemented** | SAML, SCIM, enforced MFA, and email-based password reset. |

**Other boundaries to consider:**

- **Storage:** local disk by default, with Google Cloud Storage as an alternative.
  There is **no S3 driver** yet.
- **Distribution:** backend and frontend ship as **source, not images**;
  Docker Compose builds them locally. Client artifacts are released separately:
  the runner as a multi-arch image (`ghcr.io/valaris-studio/backplane-runner`)
  and standalone binaries with checksums
  ([darwin/linux/windows × arm64/amd64](https://storage.googleapis.com/backplane-artifacts/runner/v0.8.11/SHA256SUMS)),
  and the MCP server through `uvx backplane-mcp`.
- **GitLab PAT connections are supported** for repository credentials and backend
  merge-queue plumbing. The runner forge driver for GitLab does not yet open,
  review, or merge merge requests. Those lifecycle operations currently support
  **GitHub and Gitea**.

## Telemetry

🔒 **Telemetry is off by default. The endpoint ships empty.**

Sending a ping requires **both** settings:

```text
BACKPLANE_TELEMETRY_ENABLED=true
BACKPLANE_TELEMETRY_ENDPOINT=<your-explicit-endpoint>
```

- **Five fields only:** a one-way hashed instance identifier, Backplane version,
  Python version, user count, and workspace count.
- **No project content:** no names, emails, workspace slugs, card content,
  repository URLs, or prompts.

Inspect the [payload implementation](backend/app/services/telemetry.py).

## Contributing

💬 **Your feedback helps shape Backplane.**

| You can help with | Where to go |
|---|---|
| **Bug reports, feature requests, and questions** | [Open an issue](https://github.com/Valaris-Studio/backplane/issues/new/choose) |
| **Security reports** | Follow [`SECURITY.md`](SECURITY.md) privately. Never open a public issue. |
| **Your own adaptations** | Fork freely under the applicable [component licenses](LICENSES.md). |

**Backplane is maintained solely by the Valaris team and is not accepting outside
code contributions yet.** External pull requests will be closed unreviewed.
We have no contributor agreement in place and want you to know before investing
time in a patch.

We expect to open contributions once the architecture settles.
[`CONTRIBUTING.md`](CONTRIBUTING.md) carries the current policy, development loop,
**Router → Service → Repository → Model** layering rules, and test-first expectation.

## License

⚖️ **Licensing follows the component.** See the full map in
**[`LICENSES.md`](LICENSES.md)**.

| Component | License |
|---|---|
| **Platform core:** `backend/`, `frontend/`, `mcp-server/` | AGPL-3.0-or-later |
| **Runner:** `runner/` | MIT |
| **Companion:** `companion/` | MIT |
| **API / OpenAPI / MCP tool schemas** | Apache-2.0 |

Third-party dependencies, including the documented **non-OSI exception (GSAP)**,
are covered in [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md).

## Naming

🏷️ **The product is Backplane.** The `valaris` MCP namespace and `VALARIS_*`
environment variables remain **stable technical identifiers** so existing agent
configurations keep working.

See the [full naming policy](docs/branding.md).

<p align="center"><strong>Keep the next session connected to the work you have already done.</strong><br>
<a href="#self-hosting">Self-host Backplane</a> · <a href="#connect-your-agent">Connect your agent</a> · <a href="https://getbackplane.ai">Explore Backplane, Cloud & support</a></p>
