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

omp-web is the browser workspace for [omp (oh-my-pi)](https://github.com/can1357/oh-my-pi): browse sessions, chat live, and configure models, providers, plugins, and skills from the web.

It is not a separate agent: omp-web runs omp's own SDK in-process, against the same `~/.omp/agent` directory, so a session started in the terminal continues in the browser and back again.

## What the web adds over the terminal

Both surfaces drive the same engine — the SDK, the session files, model roles, `SYSTEM.md`/`APPEND_SYSTEM.md` resolution, skills, plugins, MCP, and project trust — so nothing here forks the agent. What the web surface adds is everything a terminal cannot show or reach:

- **A project workspace instead of a run**: sessions grouped by project in a sidebar, cross-session search over your own prompts, fork and in-session branch navigators, and per-turn file rewind with git/baseline restore.
- **Chat beside the code**: a file tree and a previewer (PDF, DOCX, XLSX, PPTX, images, audio/video) flanking the transcript, an execution panel that shows the live plan, the tool running now, and silence/loop/failure thresholds, plus a PTY terminal pane inside the browser.
- **Remote workspaces**: browse SSH hosts and Docker containers from the sidebar; open any folder as a workspace either through an sshfs mount (the full builtin tool set operates on the remote tree) or through dedicated SSH-forwarded `read`/`write`/`edit`/`bash`/`glob`/`grep` tools that run on the remote host without a mount.
- **Configuration and control without the terminal**: provider API keys and OAuth logins, model-connection tests, `models.yml` editing, plugin and skill management, MCP server config, extension permission grant/revoke with per-action approval prompts, model-role assignment, and a password lock for the web server.
- **Collaboration**: share links with expiry serving a public read-only page, dense HTML session export, local feedback tickets, operator-published notice banners, and a settings/session export-and-import archive for moving machines.
- **Different input paths**: voice dictation through the browser's speech API, and QR-code pairing so a phone can command the same server.
- **Maintenance chrome**: an inline update indicator with release notes, an onboarding card that offers one-click migration of legacy Claude/Codex/agents-era configs into `.omp/`, and local usage aggregates (message/tool counts, 14-day activity) derived from your own transcripts.

The terminal is not lost: the embedded PTY pane, configurable send/newline keybindings, and the same model-role and tool controls keep terminal habits available on the web.

## Features

- **Pick work back up**: browse previous omp conversations by project without digging through terminal history or session paths.
- **Route by role**: assign and switch models per scope of work — the roles omp already uses for subagents, plan mode, and commits.
- **Try different directions safely**: continue from an earlier message or fork a session into a separate route.
- **Work across branches**: switch Git worktrees from the sidebar so new sessions and the Explorer follow the checkout you choose.
- **Chat beside the project**: browse files on the left and preview source, docs, images, audio, and PDFs on the right while the agent works.
- **See session state clearly**: context usage, cost, compaction state, and system prompt details are visible from the top bar.
- **Configure less from the terminal**: manage providers, logins/API keys, model tests, plugins, and skill switches from the web UI.
- **Use the interface in your language**: switch between the supported UI languages from the top bar.

## Installation

omp-web serves its API on **Bun**, because that is what the omp SDK requires (it is published as TypeScript sources and imports `bun:` builtins). Install Bun 1.3.14 or newer:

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

The package is scoped (`@lebenoa/omp-web`); the installed command is the
unscoped binary `omp-web` from its `bin` field.

On Windows, if `bunx` fails before startup with `EPERM: Operation not permitted (NtSetInformationFile())` while moving a package to the Bun cache, the failure is in Bun's Windows cache rename, not in omp-web. Update Bun and retry with a fresh cache:

```powershell
bun upgrade
bun pm cache rm
$env:BUN_INSTALL_CACHE_DIR = "$env:LOCALAPPDATA\omp-web-bun-cache"
New-Item -ItemType Directory -Force $env:BUN_INSTALL_CACHE_DIR | Out-Null
bunx @lebenoa/omp-web@latest
```

If an antivirus or endpoint-security process still holds the extracted directory open, use npm for dependency installation; the `omp-web` launcher still starts the server through Bun:

```powershell
npm install -g @lebenoa/omp-web@latest
omp-web
```

Then open [http://127.0.0.1:30141](http://127.0.0.1:30141). The CLI opens the browser automatically once the server is ready, and listens on `127.0.0.1` by default.

The `omp-web` entrypoint itself runs under Node or Bun; it locates Bun and re-executes the server there. Point it at a specific build with `OMP_WEB_BUN=/path/to/bun`.

### Command-line options

```bash
omp-web --port 8080              # custom port
omp-web --hostname 0.0.0.0       # expose on a trusted network
omp-web -p 8080 -H 0.0.0.0       # combine options
omp-web --no-open                # do not open the browser automatically
omp-web --authenticated          # require a password (asks for one if none is set)
omp-web --reset-password         # set a new password when the old one is lost

PORT=8080 omp-web                 # environment variable is also supported
OMP_WEB_HOSTNAME=0.0.0.0 omp-web  # explicit network exposure
OMP_WEB_ALLOWED_HOSTS=omp.internal omp-web  # allow an exact proxy/custom hostname
OMP_WEB_AUTHENTICATED=1 omp-web   # same as --authenticated
OMP_WEB_PASSWORD='a-long-random-password' omp-web  # override the stored password
OMP_WEB_NO_OPEN=1 omp-web         # useful when running as a background service
```

### Docker

A `Dockerfile` builds omp-web from source and runs it under Bun in the
container. It still needs the omp home the CLI writes, so mount it:

```bash
OMP_WEB_PASSWORD='a-long-random-password' \
OMP_UID=$(id -u) OMP_GID=$(id -g) docker compose up --build
```

That publishes <http://127.0.0.1:30141> with the password lock on, sharing
`$HOME/.omp` with the container so terminal sessions continue in the browser.
Volume layout, UID/GID matching and reverse-proxy notes: [docs/docker.md](./docs/docker.md).

### Desktop app

`src-tauri/` is a Tauri v2 shell that runs this same app as a desktop
application: the webview loads the Next.js server, which is started as a Bun
sidecar on a free loopback port. Desktop and CLI share `~/.omp`, so sessions,
credentials and model config are identical across both. Bundles are published
to the [GitHub releases](https://github.com/Lebenoa/omp-web/releases) page.
See [Development → Desktop](#desktop-tauri) for building it yourself.

## Usage

Launch omp-web (see [Installation](#installation)), and the browser opens on
<http://127.0.0.1:30141>. From there the flow is: pick a project in the
sidebar, open a past session or start a new message, and chat while the file
explorer and preview panels show the project beside the conversation. The top
bar shows context usage, cost, compaction state and the active model role
while the agent works.

**Session browsing + file explorer** — projects and past sessions on the left, the project's real file tree underneath, ready to preview or attach to a message.

![Sidebar with session browsing and the file explorer](./docs/screenshots/01-sidebar-and-explorer.png)

**Real-time chat with model roles** — the agent's tool calls, cost, context usage, and the active model role are all visible while it works.

![Chat view showing an agent run with tool calls, cost, and context usage](./docs/screenshots/02-chat-session.png)

**Chat beside the project** — browse and preview a file next to the conversation without losing your place.

![Chat pane next to a rendered Markdown file preview](./docs/screenshots/03-file-preview.png)

**Model roles, configured once, used everywhere** — assign a model per role (`default`, `smol`, `plan`, `commit`, …); both omp-web and the omp CLI read the same `models.yml`.

![Settings panel showing model role assignments](./docs/screenshots/04-settings.png)

**Full omp theme support** — omp-web reads omp's own dark/light palette mappings from `~/.omp/agent/config.yml` and applies them live, so the web view matches the terminal.

![Theme settings showing omp's dark and light palette mapping](./docs/screenshots/05-themes.png)

## Configuration

### Password access

A password locks the web interface and every API endpoint behind HTTP Basic Auth, with the fixed username `omp`. Turn it on wherever suits you:

- **Settings → Access** in the browser, to set the password and switch the lock on or off.
- **`omp-web --authenticated`**, which turns it on for this run and every later one, and asks for a password on the terminal if none has been set yet.
- **`OMP_WEB_PASSWORD`**, which overrides the stored credential for as long as it is set.

The password is stored as a `scrypt` hash in `~/.omp/agent/omp-web-auth.json` (mode `0600`) — never in plaintext, and never recoverable from the file. Forgotten it? Run `omp-web --reset-password` on the server, or open `/recover` and enter the one-time code omp-web prints on its own console.

omp-web can invoke a high-privilege agent. Basic Auth does not encrypt the password in transit, so do not expose plain HTTP to the internet. Use HTTPS through a trusted reverse proxy or a trusted VPN for remote access.
API requests accept loopback names, IP literals, the selected bind hostname, and exact comma-separated names in `OMP_WEB_ALLOWED_HOSTS`. Configure that variable when a trusted reverse proxy uses a different external hostname.

Full details, including the recovery threat model: [docs/authentication.md](./docs/authentication.md).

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

- **The model picker in the chat bar** lists the configured roles above the flat model list. Picking one switches the session onto that role's model *and records the role*, exactly like `/model` does, so the transcript and omp's retry fallbacks agree on which role is driving.
- **Models → Model roles** assigns a model to each role. Writes go to `modelRoles` in `~/.omp/agent/config.yml` (or `.omp/config.yml` when you pick **This project**), which is the same record the CLI reads — an assignment made in the browser is what your next terminal session starts with.

Session titles follow the same routing: omp-web asks omp to name a session, and omp resolves that through the `tiny` → `commit` → `smol` chain rather than the session's primary model.

The reasoning selector supports **Auto**, which lets omp select effort for each turn. The selector keeps Auto selected across reloads and shows the resolved effort separately, for example `auto (high)`. Selecting Auto explicitly also carries that preference into a new session.

### HTTP Proxy

omp-web reads the standard `HTTP_PROXY` and `HTTPS_PROXY` environment variables for server-side model and API requests. Bun reads them once at process start, so set them before launching:

On macOS or Linux:

```bash
HTTP_PROXY=http://127.0.0.1:7890 \
HTTPS_PROXY=http://127.0.0.1:7890 \
bunx @lebenoa/omp-web@latest
```

On Windows PowerShell:

```powershell
$env:HTTP_PROXY = "http://127.0.0.1:7890"
$env:HTTPS_PROXY = "http://127.0.0.1:7890"
bunx @lebenoa/omp-web@latest
```

Requests to loopback addresses are never proxied, so a local provider (Ollama, LM Studio, llama.cpp) keeps working with a proxy configured. Note that Bun does **not** currently honour `NO_PROXY` for other hosts.

### Notes

- **Data directory**: omp-web reads `~/.omp/agent/sessions` by default. Set `PI_CODING_AGENT_DIR` to point at another omp agent directory (omp kept the variable name).
- **Session files**: files are stored as `~/.omp/agent/sessions/<encoded-cwd>/<timestamp>_<uuid>.jsonl`.
- **Provider config**: the Models panel reads and writes `models.yml` in the omp agent directory. Credentials live in omp's `agent.db`, shared with the CLI. A header value that names an environment variable (bare name, no `$`) is substituted at request time.
- **Custom system prompts**: `SYSTEM.md` and `APPEND_SYSTEM.md` are picked up for browser sessions exactly as `omp` picks them up in a terminal — the project's `.omp/` (or `.claude/`, `.codex/`, `.gemini/`) first, then `~/.omp/agent/` — resolved against the session's own working directory.
- **Project trust**: opening a repository in a browser tab must not run its code, so omp-web gates a project's `.omp/extensions`, `.omp/hooks`, `.omp/tools` and `.mcp.json` behind an explicit trust decision. Skills and rules are data and load either way. See [Project trust](./docs/project-trust.md).
- **File access**: file browsing and preview are scoped to the selected project directory and working directories that appear in sessions.
- **Git worktrees**: see [Worktrees in omp-web](./docs/worktrees.md) for when the switcher appears, how new worktrees are created, and what removal does.
- **Forks vs in-session branches**: Fork creates a new `.jsonl` file. "Edit from here" creates another branch inside the same session file.
- **Skills**: the skill installer shells out to `npx skills add --agent claude-code`, which writes the `.claude/skills` layout omp discovers by default.
- **Internationalization**: see [Internationalization](./docs/i18n.md) for using translations and adding languages or UI text.

#### Downstream Session Context Menu

Electron wrappers and other downstream integrations can provide a session-row
context menu without patching `SessionSidebar`. Listen for the cancelable
`pi-web:session-row-contextmenu` browser event and call `preventDefault()`
synchronously when the integration will handle it:

```js
window.addEventListener("pi-web:session-row-contextmenu", (event) => {
  event.preventDefault();
  const { id, path, cwd, name, clientX, clientY, refresh } = event.detail;

  void openSessionMenu({ id, path, cwd, name, clientX, clientY }).then((changed) => {
    if (changed) refresh();
  });
});
```

The detail object contains `id`, `path`, `cwd`, optional `name`, pointer
coordinates, and a `refresh()` callback for actions that change the session
list. If no listener cancels the extension event, Pi Web preserves the
browser's native context menu. This hook is browser-side and independent of
Pi agent extensions.

## Development

```bash
bun install
bun run dev
```

The local dev server runs at [http://127.0.0.1:30141](http://127.0.0.1:30141).

Common checks:

```bash
bun run typecheck
bun run lint
bun test
```

Avoid running `bun run build` during local development. It writes to `.next/` and can interfere with the dev server; leave builds for release work. The exception is `bun run desktop:build`, which is safe — it stages into `src-tauri/server/.next` through `OMP_WEB_DIST_DIR` and never touches the dev `.next/`.

### Project Structure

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

Requires a Rust toolchain in addition to Bun. Useful commands (all defined in
`package.json`):

```bash
bun run desktop:dev          # tauri dev — runs `bun run dev` and opens the webview
bun run desktop:build        # stages the payload (build + production deps) and bundles
bun run desktop:fetch-bun    # downloads pinned Bun binaries into src-tauri/resources/
bun run desktop:sync-version # aligns src-tauri/ versions with package.json
bun scripts/stage-desktop.mjs --skip-build  # re-stage without rebuilding next
bun scripts/build-updater-json.mjs <tag>  # (re)generates latest.json for a release
```

`desktop:build` stages the server payload into `src-tauri/server/` (gitignored):
a production `next` build via `OMP_WEB_DIST_DIR` (the dev `.next/` is never
touched), production-only dependencies, and the Bun runtime(s) for the host
platform. The CI stage step passes `--universal`, which also bundles both
macOS architectures' native runtimes (SWC + pi-natives) for the universal
app. The bundle stays lean: no devDependencies, no webpack cache, no optional
dependencies (onnxruntime/transformers.js for local embeddings — the
platform's native runtimes are kept: `next start` and the SDK's workspace
tree load them eagerly, and a missing SWC would otherwise trigger a
package-manager download that fails in a GUI app), no client-only stats UI —
while keeping the agent's PDF and browser tools (mupdf, puppeteer-core).
Payload ~700MB, dmg ~250MB.

Pushing a `v*` tag triggers `.github/workflows/publish-desktop.yml`: it builds
macOS (universal) and Windows bundles, uploads them to a GitHub release with
Ed25519 signatures, and generates the updater manifest (`latest.json`). The
updater fetches
`https://github.com/Lebenoa/omp-web/releases/latest/download/latest.json`.
To enable that, configure two repository secrets — `TAURI_SIGNING_PRIVATE_KEY`
(contents of `~/.omp/omp-web/omp-desktop-signing.key`, generated by
`bun run desktop:signer generate`) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
macOS builds are unsigned: the first launch needs right-click → Open (Gatekeeper),
subsequent auto-updates are written by the app itself.

## Contributing

Pull requests are welcome — the repo is at
<https://github.com/Lebenoa/omp-web>, with development on `main`. Because
omp-web is a fork of
[pi-web](https://github.com/agegr/pi-web) by
[@agegr](https://github.com/agegr), a change that belongs in every downstream
fork (a pure pi-web fix, with none of omp-web's omp-specific layers) should go
upstream first.

### Fork, branch, submit

1. **Fork** the repository on GitHub and clone your fork:

   ```bash
   git clone https://github.com/YOUR_USERNAME/omp-web.git
   cd omp-web
   git remote add upstream https://github.com/Lebenoa/omp-web.git
   ```

2. **Branch** from `main` with a descriptive name:

   ```bash
   git checkout -b fix/session-sidebar-order
   ```

3. **Set up**: install [Bun 1.3.14+](https://bun.sh) and run `bun install`,
   then `bun run dev` and open http://127.0.0.1:30141.

4. **Change**, then run the checks omp-web defines and the CI mirrors:

   ```bash
   bun run typecheck
   bun run lint
   bun test
   ```

   Never run `bun run build` during development — it writes to `.next/` and
   breaks the dev server.

5. **Commit, push, and open a pull request** against
   `Lebenoa/omp-web:main`. State what changed and why; a PR that changes
   behavior should say how it was verified. The CI workflow
   (`.github/workflows/ci.yml`) runs `typecheck` and a production build on
   every pull request and push to `main`.

## License

[MIT](./LICENSE) — the same license as the pi-web and omp projects it builds on.

## Acknowledgments

omp-web started as a fork of [pi-web](https://github.com/agegr/pi-web) by
[@agegr](https://github.com/agegr), and stands on
[omp (oh-my-pi)](https://github.com/can1357/oh-my-pi) by
[@can1357](https://github.com/can1357): the SDK runs in-process, the themes
come from omp's own palettes, and the session format, model roles, skills and
rules are omp's.