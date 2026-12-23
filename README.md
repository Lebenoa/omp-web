<p align="center">
  <img src="./docs/hero.png" alt="omp-web — Browser workspace for omp" width="100%">
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@lebenoa/omp-web"><img src="https://img.shields.io/npm/v/%40lebenoa%2Fomp-web?style=flat&colorA=222222&colorB=CB3837" alt="npm version"></a>
  <a href="https://github.com/Lebenoa/omp-web/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Lebenoa/omp-web/ci.yml?branch=main&style=flat&colorA=222222" alt="CI"></a>
  <a href="https://github.com/Lebenoa/omp-web/blob/main/LICENSE"><img src="https://img.shields.io/github/license/Lebenoa/omp-web?style=flat&colorA=222222&colorB=58A6FF" alt="License"></a>
  <a href="https://www.typescriptlang.org"><img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat&colorA=222222&logo=typescript&logoColor=white" alt="TypeScript"></a>
  <a href="https://bun.sh"><img src="https://img.shields.io/badge/runtime-Bun-f472b6?style=flat&colorA=222222" alt="Bun"></a>
</p>

omp-web is the browser workspace for [omp (oh-my-pi)](https://github.com/can1357/oh-my-pi): browse past sessions, run live chats, and configure models, providers, plugins, and skills — from the web, on the same `~/.omp/agent` data your terminal uses. A session started in the CLI continues here, and back again.

It is not a separate agent: omp-web runs omp's own SDK in-process and reads the exact same session files and settings as `omp`.

## Many workspaces, at once (one shared engine)

The terminal shows one conversation at a time. **omp-web runs several agents at once — inside a single process.**

All sessions live in the same Bun server running omp's SDK. There is no server, model registry, or credential store per session: settings, auth, models, and extensions are shared by the engine, so ten open sessions cost ten *conversation contexts* in memory, not ten agents. Idle sessions are reaped after 10 minutes — only sessions actually running hold context. Parallelism here means a lot of independent conversations in view, not a lot of heavyweight processes.

- **Parallel sessions** — open any number of sessions in tabs; each keeps its own conversation and streams live. The sidebar shows every running session, so two projects (or a session and its fork) can work side by side while you watch both. Opening extra sessions is cheap: it is more context in the same process, not another engine.
- **Projects as workspaces** — sessions are grouped by project in the sidebar. Switch projects in one click; each project brings its own file tree, preview, and terminal pane.
- **Chat beside the code** — transcript in the middle, file tree on the left, and a previewer (source, PDF, DOCX, XLSX, PPTX, images, audio/video) on the right. The execution panel above shows the live plan, the exact tool running now, and silence/loop/failure thresholds — while it happens.
- **Worktrees without leaving the app** — switch a project's Git worktree (branch checkout) from the sidebar; new sessions and the Explorer follow the checkout.
- **Subagents in view** — parallel subagent runs appear in their own panel with progress, instead of reading interleaved logs.
- **Remote workspaces** — browse SSH hosts and Docker containers from the sidebar; open any folder as a workspace through an sshfs mount (full builtin tool set on the remote tree) or dedicated SSH-forwarded `read`/`write`/`edit`/`bash`/`glob`/`grep` tools that run on the remote host without a mount.

The terminal is not lost: an embedded PTY pane, configurable send/newline keybindings, and the same model-role and tool controls keep terminal habits available on the web.

## Features

- **Pick work back up** — browse previous omp conversations by project instead of digging through terminal history.
- **Try directions safely** — continue from an earlier message, or fork a session into an independent route that runs alongside the original.
- **Route by role** — assign and switch models per scope of work, the same roles omp already uses for subagents, plan mode, and commits.
- **See session state clearly** — context usage, cost, compaction state, and the active model role from the top bar, per session.
- **Configure without the terminal** — provider API keys and OAuth logins, model-connection tests, `models.yml` editing, plugin and skill management, MCP server config, extension permission grants with per-action approval prompts, and a password lock for the web server.
- **Collaborate** — share links with expiry (public read-only page), dense HTML session export, local feedback tickets, operator-published notice banners, and a settings/session archive for moving machines.
- **Different input paths** — voice dictation through the browser's speech API, and QR-code pairing so a phone can command the same server.
- **Stay current** — an inline update indicator with release notes, and a one-click migration of legacy Claude/Codex/agents-era configs into `.omp/`.

## Installation

omp-web serves its API on **Bun**, because that is what the omp SDK requires (it is published as TypeScript sources and imports `bun:` builtins). Install Bun 1.3.14+:

```bash
curl -fsSL https://bun.sh/install | bash        # macOS / Linux
powershell -c "irm bun.sh/install.ps1 | iex"    # Windows
```

**Run without installing:**

```bash
bunx @lebenoa/omp-web@latest
```

**Or install globally:**

```bash
bun add -g @lebenoa/omp-web    # or: npm install -g @lebenoa/omp-web
omp-web
```

The package is scoped (`@lebenoa/omp-web`); the installed command is the unscoped binary `omp-web` from its `bin` field. The CLI opens the browser at <http://127.0.0.1:30141> once the server is ready. The entrypoint itself runs under Node or Bun and re-executes the server under Bun; point it at a specific Bun with `OMP_WEB_BUN=/path/to/bun`.

### Command-line options

```bash
omp-web --port 8080              # custom port
omp-web --hostname 0.0.0.0       # expose on a trusted network
omp-web -p 8080 -H 0.0.0.0       # combine options
omp-web --no-open                # do not open the browser automatically
omp-web --authenticated          # require a password (asks for one if none is set)
omp-web --reset-password         # set a new password when the old one is lost

PORT=8080 omp-web                 # environment variables work too
OMP_WEB_HOSTNAME=0.0.0.0 omp-web
OMP_WEB_ALLOWED_HOSTS=omp.internal omp-web  # allow an exact proxy/custom hostname
OMP_WEB_AUTHENTICATED=1 omp-web
OMP_WEB_PASSWORD='a-long-random-password' omp-web  # overrides the stored password
OMP_WEB_NO_OPEN=1 omp-web         # useful as a background service
```

**Windows note** — if `bunx` fails at startup with `EPERM: Operation not permitted (NtSetInformationFile())`, it is Bun's Windows cache rename, not omp-web. Update Bun, clear the cache, and point the cache at a local dir:

```powershell
bun upgrade
bun pm cache rm
$env:BUN_INSTALL_CACHE_DIR = "$env:LOCALAPPDATA\omp-web-bun-cache"
New-Item -ItemType Directory -Force $env:BUN_INSTALL_CACHE_DIR | Out-Null
bunx @lebenoa/omp-web@latest
```

If an antivirus or endpoint-security process still holds the extracted directory open, install with npm (the `omp-web` launcher still starts the server through Bun):

```powershell
npm install -g @lebenoa/omp-web@latest
omp-web
```

### Docker

A `Dockerfile` builds omp-web and runs it under Bun in the container. It shares `$HOME/.omp` so terminal sessions continue in the browser:

```bash
OMP_WEB_PASSWORD='a-long-random-password' \
OMP_UID=$(id -u) OMP_GID=$(id -g) docker compose up --build
```

That publishes <http://127.0.0.1:30141> with the password lock on. Volume layout, UID/GID matching and reverse-proxy notes: [docs/docker.md](./docs/docker.md).

### Desktop app

`src-tauri/` is a Tauri v2 shell running the same app as a desktop application: the webview loads the Next.js server, started as a Bun sidecar on a free loopback port. Desktop and CLI share `~/.omp`. Bundles ship on the [GitHub releases](https://github.com/Lebenoa/omp-web/releases) page; build it yourself with [Development → Desktop](#desktop-tauri).

## Usage

Launch omp-web (see [Installation](#installation)) and the browser opens on <http://127.0.0.1:30141>. Pick a project in the sidebar, open a past session or start a new message, and chat while the file explorer and preview show the project beside the conversation.

**Sidebar: projects, sessions, and the file tree** — past sessions on the left, the project's real files underneath, ready to preview or attach.

![Sidebar with session browsing and the file explorer](./docs/screenshots/01-sidebar-and-explorer.png)

**Live run with full visibility** — the agent's tool calls, cost, context usage, and current model role while it works.

![Chat view showing an agent run with tool calls, cost, and context usage](./docs/screenshots/02-chat-session.png)

**Chat beside the project** — browse and preview a file without losing your place.

![Chat pane next to a rendered Markdown file preview](./docs/screenshots/03-file-preview.png)

**Model roles, configured once, used everywhere** — assign a model per role (`default`, `smol`, `plan`, `commit`, …); omp-web and the omp CLI read the same `models.yml`.

![Settings panel showing model role assignments](./docs/screenshots/04-settings.png)

**Themes match the terminal** — omp-web reads omp's own dark/light palette mappings from `~/.omp/agent/config.yml` and applies them live.

![Theme settings showing omp's dark and light palette mapping](./docs/screenshots/05-themes.png)

## Configuration

### Password access

A password locks the web interface and every API endpoint behind HTTP Basic Auth, with the fixed username `omp`:

- **Settings → Access** in the browser — set the password and switch the lock on or off.
- **`omp-web --authenticated`** — turns it on for this and every later run, asking for a password on the terminal if none is set.
- **`OMP_WEB_PASSWORD`** — overrides the stored credential for as long as it is set.

The password is stored as a `scrypt` hash in `~/.omp/agent/omp-web-auth.json` (mode `0600`) — never in plaintext, never recoverable from the file. Forgotten it? Run `omp-web --reset-password` on the server, or open `/recover` and enter the one-time code omp-web prints on its own console.

omp-web can invoke a high-privilege agent, and Basic Auth does not encrypt the password in transit — do not expose plain HTTP to the internet. Use HTTPS through a trusted reverse proxy or a trusted VPN for remote access. API requests accept loopback names, IP literals, the bind hostname, and exact comma-separated names in `OMP_WEB_ALLOWED_HOSTS`; set that when a trusted reverse proxy uses a different external hostname. Full details, including the recovery threat model: [docs/authentication.md](./docs/authentication.md).

### Model roles

omp does not have "the" model — it has a model per **scope of work**, and omp-web exposes the same roles the TUI's `/model` selector and `Ctrl+P` cycle use:

| Role | What it runs |
| --- | --- |
| `default` | ordinary turns |
| `smol` | cheap, fast subagent and background work |
| `slow` | deep reasoning on hard problems |
| `plan` | plan mode |
| `commit` | commit messages and changelogs |
| `task` | the model subagents spawn with |
| `advisor` | the second model that reviews every turn |
| `vision`, `designer`, `tiny` | image turns, design work, classification |

Two places surface them:

- **The model picker in the chat bar** lists the configured roles above the flat model list. Picking one switches the session onto that role's model *and records the role*, exactly like `/model`, so the transcript and omp's retry fallbacks agree on which role is driving.
- **Models → Model roles** assigns a model to each role. Writes go to `modelRoles` in `~/.omp/agent/config.yml` (or `.omp/config.yml` with **This project**) — the same record the CLI reads.

Session titles follow the same routing: omp-web asks omp to name a session, and omp resolves that through the `tiny` → `commit` → `smol` chain. The reasoning selector supports **Auto** (omp picks effort per turn), keeps Auto selected across reloads, and shows the resolved effort (e.g. `auto (high)`).

### HTTP proxy

omp-web reads the standard `HTTP_PROXY`/`HTTPS_PROXY` variables for server-side model and API requests. Bun reads them once at process start, so set them before launching:

```bash
HTTP_PROXY=http://127.0.0.1:7890 \
HTTPS_PROXY=http://127.0.0.1:7890 \
bunx @lebenoa/omp-web@latest
```

```powershell
$env:HTTP_PROXY = "http://127.0.0.1:7890"
$env:HTTPS_PROXY = "http://127.0.0.1:7890"
bunx @lebenoa/omp-web@latest
```

Loopback requests are never proxied, so a local provider (Ollama, LM Studio, llama.cpp) keeps working behind a proxy. Note that Bun does **not** currently honour `NO_PROXY` for other hosts.

### Notes

- **Data directory** — omp-web reads `~/.omp/agent/sessions` by default; set `PI_CODING_AGENT_DIR` to use another omp agent directory.
- **Provider config** — the Models panel reads and writes `models.yml`; credentials live in omp's `agent.db`, shared with the CLI. A header value that names an environment variable (bare name, no `$`) is substituted at request time.
- **Custom system prompts** — `SYSTEM.md` / `APPEND_SYSTEM.md` resolve per session cwd, exactly as in the terminal: the project's `.omp/` (or `.claude/`, `.codex/`, `.gemini/`) first, then `~/.omp/agent/`.
- **Project trust** — opening a repository in a browser tab must not run its code, so omp-web gates a project's `.omp/extensions`, `.omp/hooks`, `.omp/tools` and `.mcp.json` behind an explicit trust decision; skills and rules are data and load either way. See [docs/project-trust.md](./docs/project-trust.md).
- **File access** — browsing and preview are scoped to the selected project directory and working directories that appear in sessions.
- **Worktrees** — see [docs/worktrees.md](./docs/worktrees.md) for when the switcher appears and what branch removal does.
- **Forks vs in-session branches** — Fork creates a new `.jsonl` file; "Edit from here" creates another branch inside the same session file.
- **Skills** — the installer shells out to `npx skills add --agent claude-code`, writing the `.claude/skills` layout omp discovers by default.
- **Internationalization** — see [docs/i18n.md](./docs/i18n.md) for adding languages and UI text.

## Development

```bash
bun install
bun run dev
```

The dev server runs at [http://127.0.0.1:30141](http://127.0.0.1:30141). Checks:

```bash
bun run typecheck
bun run lint
bun test
```

Avoid `bun run build` during local development — it writes to `.next/` and can interfere with the dev server. The exception is `bun run desktop:build`, which stages into `src-tauri/server/.next` through `OMP_WEB_DIST_DIR` and never touches the dev `.next/`.

### Project structure

```text
app/
  api/
    agent/          # creates/drives AgentSession and exposes SSE events
    auth/           # OAuth and API key management through omp's AuthStorage
    cwd/browse/     # browsable server directory listing
    cwd/validate/   # custom working directory validation
    default-cwd/    # omp default working directory lookup
    files/          # file listing, reading, preview, and watching
    home/           # current user home directory
    model-roles/    # read/write omp's modelRoles (default/smol/slow/plan/…)
    models/         # available models, default model, thinking levels, roles
    models-config/  # read/write models.yml and test models
    plugins/        # omp plugin install/remove/enable/disable
    sessions/       # session reads, rename, delete, context, HTML export
    skills/         # skill listing, search, install, enable/disable
components/
  AppShell.tsx        # main layout, URL state, top panels, file tabs
  SessionSidebar.tsx  # project selector, session tree, Explorer
  DirectoryPicker.tsx # browsable and editable working-directory picker
  ChatWindow.tsx      # messages, SSE, image drag/drop, minimap
  ChatInput.tsx       # input bar, model/role/tools/thinking/compact/slash controls
  MessageView.tsx     # message, thinking, tool call/result rendering
  ModelsConfig.tsx    # provider and auth configuration panel
  ModelRolesPanel.tsx # per-role model assignment
  SkillsConfig.tsx    # skill management panel
  FileExplorer.tsx    # file tree
  FileViewer.tsx      # source, diff, image, audio, PDF, DOCX preview
lib/
  directory-browser.ts # directory normalization and safe listing helpers
  http-dispatcher.ts  # HTTP(S) proxy setup for server-side fetch
  model-roles.ts      # omp's model roles, read and written for the browser
  model-scope.ts      # enabledModels resolution shared by UI and startup
  omp-runtime.ts      # shared Settings + AuthStorage + ModelRegistry
  omp-types.ts        # structural view of omp's AgentSession
  project-trust.ts    # gates a project's executable resources
  rpc-manager.ts      # AgentSessionWrapper lifecycle and global registry
  session-reader.ts   # parses .jsonl session files and branch contexts
  normalize.ts        # normalizes toolCall field names
  file-access.ts      # file read safety boundary
  file-paths.ts       # path encoding and relative path helpers
  markdown.ts         # Markdown/Mermaid/KaTeX plugin configuration
hooks/
  useAgentSession.ts  # session loading, command sending, SSE state machine
  useAudio.ts         # completion sound
  useDragDrop.ts      # image drag/drop
  useTheme.ts         # theme switching
bin/
  omp-web.js          # CLI entrypoint; re-executes the server under Bun
  runtime.js          # Node/Bun version checks and Bun discovery
instrumentation.ts    # initializes the server HTTP dispatcher
```

### Desktop (Tauri)

Requires a Rust toolchain in addition to Bun (all commands defined in `package.json`):

```bash
bun run desktop:dev          # tauri dev — runs `bun run dev` and opens the webview
bun run desktop:build        # stages the payload (build + production deps) and bundles
bun run desktop:fetch-bun    # downloads pinned Bun binaries into src-tauri/resources/
bun run desktop:sync-version # sync the app version across manifests
```

### Downstream session context menu

Electron wrappers and other downstream integrations can provide a session-row context menu without patching `SessionSidebar`. Listen for the cancelable `pi-web:session-row-contextmenu` browser event and call `preventDefault()` synchronously when the integration will handle it:

```js
window.addEventListener("pi-web:session-row-contextmenu", (event) => {
  event.preventDefault();
  const { id, path, cwd, name, clientX, clientY, refresh } = event.detail;

  void openSessionMenu({ id, path, cwd, name, clientX, clientY }).then((changed) => {
    if (changed) refresh();
  });
});
```

The detail object contains `id`, `path`, `cwd`, optional `name`, pointer coordinates, and a `refresh()` callback for actions that change the session list. If no listener cancels the extension event, Pi Web preserves the browser's native context menu. This hook is browser-side and independent of Pi agent extensions.

## Limitations

- **One machine per server** — omp-web serves your local `~/.omp`; the phone-pairing and share links expect the same LAN/trusted network (or a reverse proxy with the password lock on).
- **Parallel sessions share one engine** — memory scales with the *active* conversation contexts (idle sessions time out after 10 minutes), not with how many tabs are open; there is no per-session server or registry.
- **Bun-only runtime** for the server half, because the omp SDK is published as TypeScript sources importing `bun:` builtins.
- **Basic Auth is not TLS** — see [Password access](#password-access) before exposing the server beyond loopback.
- **`NO_PROXY` is not honoured** by Bun's fetch for non-loopback hosts.