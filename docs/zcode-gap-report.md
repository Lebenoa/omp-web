# omp-web vs ZCode — UI Gap Report

Date: 2026-12-23 · omp-web @ HEAD (`ed6b85f`) · ZCode @ `main` (v4.2.0, 2026-12-07)

Method: source-level comparison. ZCode evidence comes from its client source
(`packages/ui/src`, `packages/web/src`) — component behavior, not screenshots.
omp-web evidence comes from this repository's components, hooks and API routes.
Claims are tied to file paths in the appendix.

Architecture at a glance:

| | omp-web | ZCode |
|---|---|---|
| Web client | Next.js 16 (server-rendered, Bun runtime) | Vite SPA + own backend (packages/server) |
| Desktop shell | Tauri (src-tauri) | Electron |
| Terminal client | omp TUI | zcode TUI |
| State | React hooks + module stores | React + Zustand (packages/ui) |
| Runtime | `@oh-my-pi/pi-*` (omp SDK) in-process | own Agent CLI (apps/zcode-cli) |
| Remote workspaces | none (local only) | SSH / WSL / Docker remotes |

---

## 1. omp-web current UI inventory

Chat & transcript
- Sessions list + tree (project-grouped, worktrees folded into main repo), `.jsonl` transcripts read directly
- Streaming with SSE reconnect + reconciliation (per-session SSE primary, running-state polling as fallback)
- Thinking blocks: collapsible, duration, `collapse by default` setting (localStorage), live last-line preview while collapsed + streaming (ZCode parity, `ed6b85f`)
- Tool-call blocks: collapsible headers; bash gets a card with command preview; a *running* bash command stays open
- Todo checklist blocks, collapsible
- Fork (new `.jsonl`) + in-session branch navigation (`BranchNavigator` + `leafId` context)
- Markdown: code blocks (syntax highlighting), mermaid diagrams, tables
- Export session to standalone HTML; per-message `data-entry-id` anchors
- Completion sound, autoplay unlock

Composer
- Model selector by role, thinking-level control, tools preset toggle, compact mode
- `.` / `c` continue shortcuts (TUI parity, resume path)
- `@` file autocomplete (fuzzy index over cwd files)
- Image attachments (drag/paste/file picker, size-limited)
- Input history (arrow keys), Enter send / Shift+Enter newline, Esc cancels
- Buttons for interrupt/stop and steer modes (follow-up / correct)
- Session search box: cross-session, user messages only, exact substring + subsequence, throttled index, jump-to-message

Progress & diagnostics (differentiator)
- Execution progress panel: plan gauge, per-turn plan history, silent/looping/failure evidence rows with jump-to-anchor, current-tool footer — all derived from runtime facts, zero model calls
- Subagents panel: running/pending subagents with retry state
- Project trust gating (`~/.omp/agent/omp-web-trusted-projects.json`), disables project extensions/MCP when untrusted

Files & workspace
- Sidebar file explorer (rename, refresh) over allow-listed roots
- File viewer in tabs (`/api/files`, plain text + code)
- Git worktrees: create/reuse/remove, dirty-removal confirmation; sessions in removed worktrees re-fold into the main project

Settings & admin
- Modal with tabs: models config (catalog, discover upstream models, test a model), model roles per scope, provider auth (OAuth, device code, API keys — shared `agent.db` with the CLI), plugins (install/remove/update/disable/enable + doctor), skills (loaded list, `disable-model-invocation` toggle, install via `skills.sh`), themes (dark/light + language), access password lock (scrypt, recovery codes)
- i18n: English + simplified Chinese (+ plugin locales); theme from omp's own `titanium`/`light`

Desktop/infra
- Tauri shell + same web UI; systemd service deployment; Tailscale-served

## 2. ZCode UI inventory (evidence-backed)

Composer
- Thought-level control (select or cycle, shows level and progress)
- Composer edit mode: load a message or queued item into an edit scope, queue edit locks, cancel/finish, workspace reset
- Slash suggestions: grouped commands, skills, subagents
- Mentions: `@`, `$`, `#` suggestion panels, grouped + virtualized
- Attachment preview side pane (reuses PreviewPane)
- Image annotation editor: select, pen, text, shape, color, undo/redo
- Voice input: mic start/stop, waveform, permission guidance
- Send/newline keybindings configurable; IME-aware

Transcript
- Virtualized turn timeline: scroll anchoring, older-history loading, find-in-transcript highlighting
- Reasoning blocks: collapsible, label + duration, streaming last-line preview (the omp-web parity target)
- Model trajectory: collapsible role/payload preview, call metadata, copy, "show all" overflow
- Change summary panel: per-turn file-change counts + file rows with diff review/open/rewind
- Assistant preview cards (files/websites; auto-open for PPTX)

Tool calls
- Dedicated renderers routed per tool identity: shell, file read/write, agent, CUA, MCP, search, workflow, question, plan, skill, task-control (unknown → fallback)
- Executed command: expandable preview + scrollable output that follows streaming until the user scrolls up
- Inline diff preview for edits; CUA screenshot dialog; nested child tool calls inside agent calls; ask-question completion view

Workspace & git
- Git: paginated commit graph (graph + table), branch creation, blocked-switch flow (review affected files → proceed), worktree management filtered by device/project
- Workspace file tree: virtualized rows, file search, changed-only filter, file actions

Terminal & previews
- xterm terminal (fit/resize, input, persistent side-pane sessions)
- Preview routing: text/code, markdown, SVG/image, audio/video, PDF, DOCX, read-only XLSX, PPTX, patches, multi-file diffs, code review (comments + line ranges)

Remote, share, sync
- Remote connections: saved devices, SSH aliases, WSL distros, Docker containers; phased connection progress + recovery
- Conversation sharing: expiry picker, public read-only landing page, manage page (visibility, import access, revoke, delete)
- Data sync: category-based, provider overview, status, blocks close while pushing
- Settings sync: per-agent selection across providers/skills

Settings & extensibility
- Settings groups: general, appearance, model providers, personalization, agent behavior, memory, subagents, plugins, MCP, skills, commands, automations, hooks, browser, remote devices, shortcuts, file search, data sync, usage, projects, worktrees, archives, shares
- Settings search (localized labels → navigate to the setting)
- UI plugins: interactive plugin pages, tool-result pages, side panes, host/service calls, page↔conversation collaboration (`UI_PLUGIN.md`; desktop-local for now), rendered via `PluginUiToolCallBlock` + side pane, marketplace picker
- Extension permissions UI: grants, grant/revoke, notification settings, recent actions

Permissions & agents
- Permission workflow settings carried by allow-responses; CUA (computer-use) permission prompts; request-security identity
- Bots: bot configuration, status, workspace access, binding; provider registry
- Grouped task rows with labeled action buttons (disabled-reason tooltips); subagent suggestions

Product chrome
- Onboarding with migration (sessions, external skills/MCP/commands, agents-file)
- Feedback center (submit + ticket views), global notices, marketing banner, login API-key form, rewards webview, update dialog with localized release notes
- Web remote control: QR code pairing from the web UI
- Command center: unified search over commands + conversations + files (`>`, `#`, `@` prefixes); quick-pick command dialog; shortcut binding recording; new-tab launcher (recent visits, file/URL search)

## 3. Gap matrix

Legend: `—` missing · `◐` partial/indirect · `=` parity · `+` omp-web ahead

| Domain | Capability | omp-web | ZCode | Delta |
|---|---|---|---|---|
| Composer | Editing a queued prompt / message | prompt-only send | edit mode + queue edit locks | — |
| Composer | Slash commands | — | grouped commands/skills/subagents | — |
| Composer | Mentions (`@` files, `$`, `#`) | `@` file autocomplete only | `@`/`$`/`#` panels, virtualized | ◐ |
| Composer | Attachments beyond images | images only | images + attachment side pane | ◐ |
| Composer | Image annotation (pen/text/shape) | — | full editor | — |
| Composer | Voice input | — | mic + waveform | — |
| Composer | Configurable send/newline bindings | fixed Enter/Shift+Enter | bindings config + IME handling | ◐ |
| Composer | Continue shortcut (`.`, `c`) | `=` (resume parity) | — | + |
| Transcript | Virtualized timeline + scroll anchoring | windowed render, anchors | virtualization + find highlight | ◐ |
| Transcript | Find-in-transcript | cross-session box only | in-transcript find highlight | ◐ |
| Transcript | Model trajectory inspection | — | collapsible role/payload + copy | — |
| Transcript | Per-turn file change summary | — | counts, diff open, rewind | — |
| Transcript | Thinking blocks | `=` (collapsible, duration, streaming preview) | — | = |
| Transcript | Fork & in-session branches | `=` (file fork + tree navigate) | — | = |
| Tools | Per-tool custom renderers | bash + generic headers | shell/file/agent/CUA/MCP/search/… | ◐ |
| Tools | Streaming command output follow | bash output panel | follow-until-scroll-up | ◐ |
| Tools | Inline edit diff | file diff parse in markdown (`parseUnifiedPatch`) | dedicated inline diff block | ◐ |
| Tools | Nested agent/subagent calls | subagent panel (statuses) | nested renderer + grouped rows | ◐ |
| Progress | Plan gauge + turn history + evidence | `+` (silence/loops/failures, jump) | plan badges/task rows only | + |
| Progress | Subagent oversight | `=` (panel, retry state) | same class | = |
| Workspace | File tree | flat explorer | virtualized + search + changed-only | ◐ |
| Workspace | Git graph / branch flow | — | graph, branch dialogs, blocked-switch | — |
| Workspace | Terminal in UI | — | xterm, side panes | — |
| Workspace | File previews | text/code only | PDF/DOCX/XLSX/PPTX/media/diff/code review | — |
| Remote | SSH/WSL/Docker workspaces | — | full remote flows | — |
| Share | Conversation links | export-to-HTML | expiry, public page, manage/revoke | ◐ |
| Sync | Data/settings sync | — | provider sync dialogs | — |
| Settings | Settings search | — | localized search → jump | — |
| Settings | Scope | models, roles, providers, plugins, skills, theme, access | 20+ groups incl. memory, hooks, automations, browser | ◐ |
| Extensibility | UI plugins (runtime surfaces) | plugin toggle only | pages, side panes, tool rows, marketplace | — |
| Extensibility | Extension permission grants | trust gate only | grant/revoke UI | ◐ |
| Permissions | Per-action permission prompts | — | workflow + CUA prompts | — |
| Bots | Bot/bind config UI | — | BotsDialog | — |
| Chrome | Onboarding, feedback, notices, rewards, update notes | update indicator | full suite | — |
| Chrome | Command center / quick pick | — | commands+conversations+files, kbd | — |
| Chrome | Web remote control (QR) | — | pairing flow | — |
| i18n | Locales | en + zh-CN (+plugins) | en + zh-CN (+ locale plugins) | = |
| Theme | Dark/light | omp titanium/light | themed too | = |
| Auth | Password access lock | `+` (scrypt, recovery) | API-key login | + |
| Search | Cross-session message search | `+` (subsequence, jump) | per-workspace file search | + |
| Desktop | Shell | `=` Tauri | Electron | = |
| Safety | Project trust | `+` (explicit gate) | permission prompts | + |

## 4. Highest-value gaps, in suggested order

| # | Gap | Value | Effort | Dependencies / notes |
|---|---|---|---|---|
| 1 | Slash commands (+ skill/subagent entries) | high, daily | S–M | client-only; reuse existing preset/skill lists |
| 2 | Per-turn file change summary | high | M | omp already emits `writtenFiles`/patches; needs per-turn aggregation + diff UI |
| 3 | Quick pick / command center | high | S–M | client-only; route table exists |
| 4 | Office/PDF/media previews | medium-high | M | server-side converters (like `/api/files`) + viewer |
| 5 | Composer edit mode (edit last message) | medium | M | needs a server command to rewrite a message or a steer wrapper |
| 6 | Terminal pane | medium | L | needs a PTY bridge; omp-web server has no terminal backend |
| 7 | Git graph/branch UI | medium | M+ | `worktree.ts` already shells git; add read endpoints + pane |
| 8 | In-transcript find | medium | S | windowed render makes it cheap-ish; reuse session-search |
| 9 | Per-action permission prompts | medium | L | requires SDK-level hooks omp does not expose |
| 10 | Remote workspaces | low-medium | L | new transport layer, proxy, file routing |
| — | Sharing links, sync, UI plugins, voice, image editor | — | L each | independent infra projects |

## 5. What omp-web already does better / parity

- Progress diagnostics: silence/loop/failure evidence with jump-to-anchor and per-turn plan history — ZCode has task rows, not this.
- Cross-session user-message search with subsequence matching.
- Password access lock (scrypt, recovery) vs ZCode's plain API-key gate.
- Project trust gate as an explicit decision point.
- Fork + in-session branches as first-class UI; open `.jsonl` format parity with the omp TUI.
- Continue shortcuts (TUI parity), collapse-by-default thinking, streaming thinking preview (recently added, ZCode-class).
- Both sides: dark/light themes from the same design system as their TUIs, collapsible thinking, collapsible tool calls, streaming tolerance (reconnect/reconciliation), subagent visibility, worktrees.

## Appendix — evidence paths

ZCode (repo `zai-org/ZCode`, branch `main`):
- Composer: `packages/ui/src/chat-input-toolbar/ThoughtLevelCycleControl.tsx`, `chat-input-toolbar/display.tsx`, `composer-edit-mode/useComposerEditMode.ts` + `ComposerEditBar.tsx`, `slashCommandPanelSections.tsx`, `mentions/MentionPlugin.tsx` + `mentions/components/MentionPanel.tsx`, `attachment-preview/AttachmentPreviewSidePane.tsx`, `image-preview-editor/ImageEditorToolbar.tsx` + `ImagePreviewSurface.tsx`, `voice-input/ui/VoiceInputControls.tsx`
- Transcript: `packages/ui/src/v4/ConversationTurnRow.tsx`, `ConversationRowView.tsx`, `ConversationTimeline.tsx`, `ConversationUserInputBubble.tsx`, `components/ai-elements/reasoning.tsx`, `ModelTrajectoryExpandableMessage.tsx`, `MessageChangeSummaryPanel.tsx`, `AssistantPreviewCards.tsx`
- Tool blocks: `packages/ui/src/ToolCallBlocks/resolveRenderer.ts`, `ToolSummaryRow.tsx`, `renderers/ExecuteCommand.tsx`, `ExecuteOutput.tsx`, `EditInlineDiffContent.tsx`, `CuaScreenshotSection.tsx`, `renderers/agent.tsx`, `renderers/ask-question.tsx`
- Workspace/git: `packages/ui/src/git-graph/GitGraphDialog.tsx`, `git-branch-switcher/GitBranchDialogs.tsx`, `managed-worktrees/ManagedWorktreeCreationView.tsx`, `workspace-file-tree/WorkspaceFileTree.tsx`, `git-action-menu/display.ts`
- Terminal/previews: `packages/ui/src/terminal/TerminalSession.tsx`, `previewPaneContent.tsx`, `previewPanePdfContent.tsx`, `previewPaneOfficeDocxContent.tsx`, `previewPaneOfficeXlsxContent.tsx`, `previewPanePptxContent.tsx`, `previewPaneMediaContent.tsx`, `previewPaneCodeReview.ts`
- Remote/share/sync: `packages/ui/src/remote-connection/RemoteConnectionSelection.tsx`, `remote-connection/RemoteConnectionConnectingStep.tsx`, `remote/remoteWorkspaceController.ts`, `conversation-share-interaction/ConversationSharePopover.tsx` + `ConversationShareExpiryPicker.tsx`, `packages/web/src/share/ConversationShareLandingPage.tsx`, `packages/web/src/share-manage/ConversationShareManagePage.tsx`, `data-sync/ui/DataSyncDialog.tsx`, `settings-sync/SettingsSyncSelectionStep.tsx`
- Settings/plugins/permissions: `packages/ui/src/settings/settingsPageConfig.ts`, `settings-search/SettingsSearch.tsx`, `UI_PLUGIN.md`, `plugin-ui/PluginUiToolCallBlock.tsx`, `plugin-ui/components/PluginUiSidePane.tsx`, `extension-slots/components/ExtensionPermissionsSection.tsx`, `workspace-plugin-preview/WorkspacePluginPreview.tsx`, `permissionWorkflowSettings.ts`, `cua-permission/CuaPermissionObservationAttachment.tsx`, `request-security.ts`
- Chrome: `packages/ui/src/BotsDialog.tsx`, `workspace-grouped-tasks/task-row-action-button.tsx`, `quickpick/QuickPickCommandDialog.tsx`, `command-center/CommandCenterDialog.tsx`, `shortcuts/bindings.ts`, `new-tab-launcher/NewTabLauncher.tsx`, `onboarding/OnboardingDialog.tsx`, `feedback/FeedbackCenter.tsx`, `global-notice/GlobalNoticeSurface.tsx`, `login/LoginApiKeyForm.tsx`, `rewards/RewardsWebview.tsx`, `updateStatusModel.ts`, `updateReleaseNotes.ts`, `web-remote-control/WebRemoteControlDialog.tsx`

omp-web (this repository):
- Composer: `components/ChatInput.tsx` (image attachments, `@` autocomplete, thinking level, history), `lib/image-attachments.ts`, `lib/file-fuzzy.ts`
- Transcript: `components/MessageView.tsx` (thinking/tool/todo blocks), `hooks/useThinkingCollapse.ts`, `components/BranchNavigator.tsx`, `hooks/useAgentSession.ts`, `components/MarkdownBody.tsx`
- Progress: `lib/agent-progress.ts`, `components/ExecutionProgressPanel.tsx`, `components/SubagentPanel.tsx`
- Workspace: `components/FileExplorer.tsx`, `components/FileViewer.tsx`, `lib/worktree.ts`, `app/api/worktrees/route.ts`
- Search: `lib/session-search.ts`, `components/SessionSearchBox.tsx`
- Settings/admin: `components/SettingsConfig.tsx`, `components/ModelsConfig.tsx`, `components/ModelRolesPanel.tsx`, `components/PluginsConfig.tsx`, `components/SkillsConfig.tsx`, `bin/web-auth-store.js`, `app/api/web-access/route.ts`
- Trust: `lib/project-trust.ts`, `docs/project-trust.md`
- Desktop: `src-tauri/`