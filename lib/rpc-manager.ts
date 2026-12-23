import { getSetting } from "@/lib/omp-settings";
import type { ConfiguredThinkingLevel } from "@oh-my-pi/pi-coding-agent/utils/render-utils";
import {
  createAgentSession,
  type CreateAgentSessionOptions,
  discoverSessionExtensionPaths,
  getAgentDir,
  initTheme,
  SessionManager,
} from "@oh-my-pi/pi-coding-agent";
import { KeybindingsManager } from "@oh-my-pi/pi-coding-agent";
import { PLAIN_THEME } from "@oh-my-pi/pi-tui/theme/plain";
import type { ExtensionTheme } from "@oh-my-pi/pi-coding-agent/extensibility/extensions/render-types";
import { buildAvailableSlashCommands } from "@oh-my-pi/pi-coding-agent/slash-commands/available-commands";
import { BUILTIN_SLASH_COMMAND_DEFS } from "@oh-my-pi/pi-coding-agent/slash-commands/builtin-registry";
import { executeAcpBuiltinSlashCommand, type AcpBuiltinSlashCommandResult } from "@oh-my-pi/pi-coding-agent/slash-commands/acp-builtins";
import { discoverCustomToolPaths } from "@oh-my-pi/pi-coding-agent/extensibility/custom-tools";
import { initializeExtensions } from "@oh-my-pi/pi-coding-agent/modes/runtime-init";
import { isContinueShortcut } from "@oh-my-pi/pi-coding-agent/modes/settings";
import { readPlanFile } from "@oh-my-pi/pi-coding-agent/plan-mode/plan-files";
import {
  readRpcSubagentTranscript,
  RpcSubagentRegistry,
} from "@oh-my-pi/pi-coding-agent/modes/rpc/rpc-subagents";
import { randomUUID } from "crypto";
import { execFile } from "child_process";
import { promisify } from "util";
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from "fs";
import { resolve } from "path";
import { validateAgentImages } from "./image-attachments";
import { invalidateModelsCache } from "./models-cache";
import { resolveVisibleModels, selectInitialModelScope } from "./model-scope";
import { groupTurnChanges } from "./turn-changes";
import { cacheSessionPath, invalidateSessionListCache } from "./session-reader";
import { untrustedProjectSessionOptions } from "./project-trust";
import { resolveSessionSystemPrompts } from "./session-system-prompt";
import { readDefaultModelRole } from "./model-roles";
import { getOmpRuntime, getSettingsForCwd } from "./omp-runtime";
import { PRESET_FULL } from "./tool-presets";
import { persistExplicitStartupPreferences } from "./startup-preferences";
import type { SlashCommandInfo } from "./omp-types";
import type { AgentSessionLike, ExtensionApprovalAnswerLike, ExtensionUiContextLike, ToolInfo } from "./omp-types";
import { parseApprovalAnswer } from "./approval-answers";
import { GoalModeController } from "./goal-mode";
import { WebPlanController } from "./plan-mode";
import { WebLoopController } from "./loop-mode";
import { readRemoteMarker } from "./remote-session";
import { createRemoteTools } from "./remote-tools";
import { createSshRemoteRunner } from "./remote-runner";
import { mountRemoteWorkspace } from "./remote-mount";
import { reconnectMcpManagerServer } from "@oh-my-pi/pi-coding-agent/mcp/oauth-reauth";
import type { MCPManager } from "@oh-my-pi/pi-coding-agent/mcp/manager";
import type {
  ExtensionAskDialogResult,
  ExtensionUiRequest,
  ExtensionUiResponse,
  ExtensionWidgetItem,
  SessionInfo,
  SessionMessageEntry,
  SubagentSnapshot,
} from "./types";
import { createHeadlessCustomUiTui, DEFAULT_CUSTOM_UI_COLUMNS } from "./custom-ui-terminal";

// ============================================================================
// Types
// ============================================================================

export interface AgentEvent {
  type: string;
  [key: string]: unknown;
}

type EventListener = (event: AgentEvent) => void;

type PendingUiResponse = {
  resolve: (response: ExtensionUiResponse) => void;
  cancel: () => void;
};

type CustomUiComponent = {
  render: (width: number) => string[];
  handleInput?: (data: string) => void;
  dispose?: () => void;
  invalidate?: () => void;
};

type ActiveCustomUi = {
  component: CustomUiComponent;
  width: number;
  resolve: (value: unknown) => void;
  settled: boolean;
};

type ExtensionUiRequestBody = Record<string, unknown> & {
  method: ExtensionUiRequest["method"];
  timeout?: number;
  expiresAt?: number;
};

type ExtensionBindingOptions = {
  forceEmptySystemPrompt?: boolean;
};

const RUNNING_STATE_EVENT_TYPES = new Set([
  "agent_start",
  "agent_end",
  "agent_settled",
  "auto_compaction_start",
  "auto_compaction_end",
  "compaction_start",
  "compaction_end",
]);

const IDLE_RESET_EVENT_TYPES = new Set([
  "agent_end",
  "agent_settled",
  "auto_compaction_end",
  "compaction_end",
]);

const MAX_SUBAGENT_HISTORY = 128;

const HANDOFF_ALLOWED_COMMAND_TYPES: Record<string, true> = {
  abort: true,
  extension_ui_input: true,
  extension_ui_response: true,
  get_commands: true,
  get_last_assistant_text: true,
  get_session_stats: true,
  get_state: true,
  get_subagent_messages: true,
  get_subagents: true,
  get_tools: true,
};

type ForkBranchEntry = {
  id?: string;
  type?: string;
  message?: { role?: string };
};

export function resolveForkEntryId(
  entries: readonly ForkBranchEntry[],
  requestedEntryId?: unknown,
): string | undefined {
  if (typeof requestedEntryId === "string" && requestedEntryId.length > 0) return requestedEntryId;
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    if (entry?.type === "message" && entry.message?.role === "user" && entry.id) return entry.id;
  }
  return undefined;
}

export interface RpcSessionStartOptions {
  toolNames?: string[];
  initialModel?: { provider: string; modelId: string };
  thinkingLevel?: ConfiguredThinkingLevel;
}

const CODING_TOOL_NAMES: Record<string, true> = Object.fromEntries(
  PRESET_FULL.map((name) => [name, true]),
);

// Extensions require a complete Theme, while the web UI applies its own styling.
const PLAIN_TEXT_THEME: ExtensionTheme = {
  ...PLAIN_THEME,
  bold: (text) => text,
  italic: (text) => text,
  underline: (text) => text,
  strikethrough: (text) => text,
  inverse: (text) => text,
};
const CUSTOM_UI_KEYBINDINGS = KeybindingsManager.inMemory();

function withExtensionTools(session: AgentSessionLike, toolNames: string[]): string[] {
  if (toolNames.length === 0) return [];

  const extensionToolNames = session
    .getAllToolNames()
    .filter((name) => CODING_TOOL_NAMES[name] !== true);

  return [...new Set([...toolNames, ...extensionToolNames])];
}

/** Tool descriptors for the browser's tool picker. */
function listTools(session: AgentSessionLike): ToolInfo[] {
  return session.getAllToolNames().map((name) => ({
    name,
    description: session.getToolByName(name)?.description ?? "",
  }));
}

type AvailableCommandsSession = Parameters<typeof buildAvailableSlashCommands>[0];
// omp 19.8.7 gates builtins behind host features (plan/loop/goal). The browser
// runs all three through the shared session handlers, mirroring rpc-mode.ts.
type HostFeatures = NonNullable<Parameters<typeof buildAvailableSlashCommands>[1]>;

function appendSlashCommand(
  commands: SlashCommandInfo[],
  seenNames: Set<string>,
  command: SlashCommandInfo,
): void {
  const name = command.name.trim();
  if (!name || seenNames.has(name)) return;
  seenNames.add(name);
  commands.push({ ...command, name });
}

/**
 * Browser-native builtins with no shared SDK handler; advertised with their
 * canonical registry metadata. `/goal` is a mode command omp implements as a
 * TUI-only handler, so it never reaches ACP discovery; omp-web drives the same
 * GoalRuntime itself (lib/goal-mode.ts) and advertises it here.
 */
export const BROWSER_NATIVE_SLASH_COMMANDS = ["fork", "goal"] as const;

/**
 * Registry metadata that does not describe the browser handler. omp 18.10 gave
 * /fork pane/window/tab subcommands that open the fork in a terminal
 * multiplexer; the browser fork ignores them, so it keeps its own description.
 */
const BROWSER_NATIVE_DESCRIPTIONS: Partial<Record<(typeof BROWSER_NATIVE_SLASH_COMMANDS)[number], string>> = {
  fork: "Create a new fork from a previous message",
};

/**
 * Keep the browser palette aligned with omp's own command registry and
 * discovery pipeline. Shared text/ACP builtins and every discovered
 * extension/custom/MCP/file/skill command come from the SDK discovery;
 * browser-native /fork is added explicitly from the canonical builtin registry
 * because it has no shared SDK handler yet. /handoff gained one in omp 18, so
 * it now arrives through discovery like every other shared builtin.
 */
export async function getAvailableSlashCommands(session: AgentSessionLike): Promise<SlashCommandInfo[]> {
  const commands: SlashCommandInfo[] = [];
  const seenNames = new Set<string>();

  const hostFeatures: HostFeatures = { plan: true, loop: true, goal: true };
  const discovered = await buildAvailableSlashCommands(session as unknown as AvailableCommandsSession, hostFeatures);
  for (const command of discovered) {
    appendSlashCommand(commands, seenNames, command);
  }

  for (const name of BROWSER_NATIVE_SLASH_COMMANDS) {
    const builtin = BUILTIN_SLASH_COMMAND_DEFS.find((def) => def.name === name);
    if (!builtin) continue;
    const browserDescription = BROWSER_NATIVE_DESCRIPTIONS[name];
    const hint = builtin.inlineHint;
    // A browser-specific description means the registry's subcommands don't apply.
    const subcommands = browserDescription ? undefined : builtin.subcommands;
    appendSlashCommand(commands, seenNames, {
      name: builtin.name,
      aliases: builtin.aliases,
      description: browserDescription ?? builtin.description,
      source: "builtin",
      ...(hint ? { input: { hint } } : {}),
      ...(subcommands ? { subcommands } : {}),
    });
  }

  // Prompt templates are a separate SDK resource from custom commands and
  // file-based commands, so retain them explicitly in the browser contract.
  for (const template of session.promptTemplates) {
    appendSlashCommand(commands, seenNames, {
      name: template.name,
      description: template.description,
      source: "prompt",
      ...(template.source ? { path: template.source } : {}),
    });
  }

  return commands;
}

// ============================================================================
// AgentSessionWrapper
// Wraps AgentSession with the same interface the rest of the app expects
// ============================================================================

const execFileAsync = promisify(execFile);

/** Counts user messages in a session file; with `untilEntryId` counts only up to it. */
function countUserMessages(sessionFile: string, untilEntryId?: string): number {
  try {
    let count = 0;
    for (const line of readFileSync(sessionFile, "utf8").split("\n")) {
      if (!line.trim()) continue;
      try {
        const entry = JSON.parse(line) as { type?: string; id?: string; message?: { message?: { role?: string }; role?: string } };
        if (entry.type !== "message") continue;
        const role = entry.message?.message?.role ?? entry.message?.role;
        if (role !== "user") continue;
        count += 1;
        if (untilEntryId !== undefined && entry.id === untilEntryId) break;
      } catch {
        // unparseable line — skip
      }
    }
    return count;
  } catch {
    return 0;
  }
}

function relativeGitPath(filePath: string, root: string): string {
  return filePath.startsWith(root + "/") ? filePath.slice(root.length + 1) : filePath;
}

/** Quotes a path for `git cat-file HEAD:<path>`: requires a leading / and core.quotePath escapes. */
function escapeGitPath(filePath: string, root: string): string {
  const relative = filePath.startsWith(root + "/") ? filePath.slice(root.length + 1) : filePath;
  return `"${relative.replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}"`;
}

export class AgentSessionWrapper {
  readonly runtimeId = `runtime:${randomUUID()}`;
  private listeners: EventListener[] = [];
  private pendingUiResponses = new Map<string, PendingUiResponse>();
  private pendingUiRequests = new Map<string, AgentEvent>();
  private activeCustomUis = new Map<string, ActiveCustomUi>();
  private extensionStatuses = new Map<string, string>();
  private extensionWidgets = new Map<string, ExtensionWidgetItem>();
  private promptRunning = false;
  // Pre-turn file baselines for the per-turn rewind: one entry per turn (in
  // prompt order), each the git-status + bytes of the files that were already
  // dirty when the turn began. Clean files rewind through git checkout; only
  // this map can restore a file that was dirty before the turn.
  private turnBaselineRing: Array<Map<string, { bytes: Buffer | null; status: string }>> = [];
  private turnBaselineDir: string | null = null;
  /** User messages already in the file when the first baseline was captured. */
  private turnBaselineStartUserCount: number | null = null;
  // Set while the handoff RPC is in flight so state polls and the running-set
  // stay honest during the long oneshot generation + session transition.
  private handoffRunning = false;
  private extensionsBound = false;
  private extensionBindingPromise: Promise<void> | null = null;
  private extensionBindingError: unknown = null;
  private forceEmptySystemPrompt = false;
  private unsubscribe: (() => void) | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private onDestroyCallback: (() => void) | null = null;
  private shutdownPromise: Promise<void> | null = null;
  private readonly subagents: RpcSubagentRegistry;
  // The SDK registry removes terminal entries after emitting their lifecycle frame.
  // Keep a bounded per-session copy so state requests can still expose history.
  private readonly subagentHistory = new Map<string, SubagentSnapshot>();
  private goalModeController: GoalModeController | null = null;
  private planModeController: WebPlanController | null = null;
  private loopModeController: WebLoopController | null = null;
  /** This session's MCP manager, created lazily for /mcp reauth + reconnects. */
  private mcpManager: MCPManager | null = null;
  private mcpManagerLoading: Promise<MCPManager | null> | null = null;
  private _alive = true;

  constructor(
    public readonly inner: AgentSessionLike,
    eventBus: ConstructorParameters<typeof RpcSubagentRegistry>[0],
  ) {
    this.subagents = new RpcSubagentRegistry(eventBus, (frame) => {
      const event = frame as unknown as AgentEvent;
      this.rememberSubagentFrame(event);
      this.emit(event);
      this.resetIdleTimer();
      notifyRunningChange();
    });
    this.subagents.setSubscriptionLevel("progress");
  }

  private rememberSubagentSnapshot(snapshot: SubagentSnapshot): void {
    this.subagentHistory.set(snapshot.id, snapshot);
    if (this.subagentHistory.size <= MAX_SUBAGENT_HISTORY) return;
    const removable = [...this.subagentHistory.values()]
      .filter((entry) => entry.status !== "pending" && entry.status !== "running")
      .sort((left, right) => left.lastUpdate - right.lastUpdate);
    while (this.subagentHistory.size > MAX_SUBAGENT_HISTORY && removable.length > 0) {
      const oldest = removable.shift();
      if (oldest) this.subagentHistory.delete(oldest.id);
    }
  }

  private rememberSubagentFrame(event: AgentEvent): void {
    if (event.type === "subagent_progress") {
      const payload = event.payload as { progress?: { id?: string } } | undefined;
      const id = payload?.progress?.id;
      if (!id) return;
      const live = this.subagents.getSubagents().find((entry) => entry.id === id);
      if (live) this.rememberSubagentSnapshot(live as unknown as SubagentSnapshot);
      return;
    }
    if (event.type !== "subagent_lifecycle") return;
    const payload = event.payload as {
      id?: string;
      index?: number;
      agent?: string;
      agentSource?: "bundled" | "user" | "project";
      description?: string;
      status?: "started" | "completed" | "failed" | "aborted";
      sessionFile?: string;
      parentToolCallId?: string;
    } | undefined;
    if (!payload?.id || !payload.status) return;
    const live = this.subagents.getSubagents().find((entry) => entry.id === payload.id);
    if (payload.status === "started") {
      if (live) this.rememberSubagentSnapshot(live as unknown as SubagentSnapshot);
      return;
    }
    const previous = (live as unknown as SubagentSnapshot | undefined) ?? this.subagentHistory.get(payload.id);
    const terminalStatus: SubagentSnapshot["status"] = payload.status === "failed"
      ? "failed"
      : payload.status === "aborted"
        ? "aborted"
        : "completed";
    this.rememberSubagentSnapshot({
      id: payload.id,
      index: payload.index ?? previous?.index ?? 0,
      agent: payload.agent ?? previous?.agent ?? payload.id,
      agentSource: payload.agentSource ?? previous?.agentSource ?? "bundled",
      description: payload.description ?? previous?.description,
      status: terminalStatus,
      task: previous?.task,
      assignment: previous?.assignment,
      sessionFile: payload.sessionFile ?? previous?.sessionFile,
      lastUpdate: Date.now(),
      parentToolCallId: payload.parentToolCallId ?? previous?.parentToolCallId,
      progress: previous?.progress
        ? { ...previous.progress, status: terminalStatus }
        : undefined,
    });
  }

  private getSubagentSnapshots(): SubagentSnapshot[] {
    for (const live of this.subagents.getSubagents()) {
      const snapshot = live as unknown as SubagentSnapshot;
      this.rememberSubagentSnapshot(snapshot);
    }
    const snapshots = new Map(this.subagentHistory);
    for (const live of this.subagents.getSubagents()) {
      const snapshot = live as unknown as SubagentSnapshot;
      snapshots.set(snapshot.id, snapshot);
    }
    return [...snapshots.values()].sort((left, right) => {
      const leftActive = left.status === "pending" || left.status === "running";
      const rightActive = right.status === "pending" || right.status === "running";
      if (leftActive !== rightActive) return leftActive ? -1 : 1;
      if (leftActive) return left.index - right.index || left.id.localeCompare(right.id);
      return right.lastUpdate - left.lastUpdate || left.id.localeCompare(right.id);
    });
  }

  get sessionId(): string {
    return this.inner.sessionId;
  }

  get extensionRunner(): { getLoadedExtensions(): readonly unknown[] } | undefined {
    return this.inner.extensionRunner;
  }

  get sessionFile(): string {
    return this.inner.sessionFile ?? "";
  }

  get cwd(): string {
    return this.inner.sessionManager.getCwd();
  }

  isAlive(): boolean {
    return this._alive;
  }

  isRunning(): boolean {
    return this._alive && (
      this.promptRunning
      || this.handoffRunning
      || this.inner.isStreaming
      || this.inner.isCompacting
      || this.inner.isBashRunning
      || this.subagents.getSubagents().length > 0
    );
  }
  bindToolUiContext(setter: (uiContext: ExtensionUiContextLike, hasUI: boolean) => void): void {
    setter(this.createExtensionUiContext(), true);
  }


  start(): void {
    this.syncPlanModeFromSession();
    void this.goalMode.restore().catch((error) => {
      console.error(
        "[omp-web] failed to restore goal mode:",
        error instanceof Error ? error.message : error,
      );
    });
    this.unsubscribe = this.inner.subscribe((sessionEvent) => {
      // SDK event members are closed interfaces; the browser stream treats them
      // as open records (omp 18.10's cache_warming_* events made that explicit).
      const event = sessionEvent as unknown as AgentEvent;
      if (event.type === "agent_end") {
        invalidateSessionListCache();
      }
      if (IDLE_RESET_EVENT_TYPES.has(event.type)) this.resetIdleTimer();
      this.emit(event);
      if (RUNNING_STATE_EVENT_TYPES.has(event.type)) notifyRunningChange();
      this.loopMode.observe(sessionEvent);      void this.goalMode.handleSessionEvent(event).catch((error) => {
        console.error(
          "[omp-web] goal mode failed to handle a session event:",
          error instanceof Error ? error.message : error,
        );
      });
    });
    this.resetIdleTimer();
    notifyRunningChange();
  }

  setForceEmptySystemPrompt(force: boolean): void {
    this.forceEmptySystemPrompt = force;
    this.applyForcedEmptySystemPrompt();
  }

  beginExtensionBinding(options: ExtensionBindingOptions = {}): void {
    void this.ensureExtensionsBound(options).catch((err) => {
      console.error("[omp-web] failed to dispatch session_start to extensions:", err instanceof Error ? err.message : err);
    });
  }

  async waitUntilReady(): Promise<void> {
    await this.waitForExtensionsBound();
  }

  private ensureExtensionsBound(options: ExtensionBindingOptions = {}): Promise<void> {
    if (options.forceEmptySystemPrompt) this.forceEmptySystemPrompt = true;
    if (this.extensionsBound) {
      this.applyForcedEmptySystemPrompt();
      return Promise.resolve();
    }
    if (this.extensionBindingPromise) return this.extensionBindingPromise;

    this.extensionBindingError = null;
    this.extensionBindingPromise = (async () => {
      if (!this._alive) return;
      // omp wires extensions the same way for every non-interactive host; reuse
      // its shared initializer so omp-web sessions expose exactly the action set
      // `omp --mode rpc` does, then layer our browser-backed UI context on top.
      await initializeExtensions(this.inner as never, {
        uiContext: this.createExtensionUiContext() as never,
        reportSendError: (action, error) => this.emit({
          type: "extension_error",
          extensionPath: action,
          event: "send",
          error: error.message,
        }),
        reportRuntimeError: (error) => this.emit({
          type: "extension_error",
          extensionPath: error.extensionPath,
          event: error.event,
          error: error.error,
        }),
        onShutdown: () => this.emit({
          type: "extension_ui_request",
          id: randomUUID(),
          method: "notify",
          notifyType: "warning",
          message: "Extension requested shutdown, but shutdown is not supported in omp-web.",
        } as ExtensionUiRequest as AgentEvent),
      });
      this.extensionsBound = true;
      this.applyForcedEmptySystemPrompt();
      console.log(`[omp-web] session_start dispatched to extensions for session ${this.inner.sessionId}`);
    })().catch((err) => {
      this.extensionBindingError = err;
      throw err;
    });

    return this.extensionBindingPromise;
  }

  private async waitForExtensionsBound(): Promise<void> {
    try {
      if (this.extensionBindingPromise) await this.extensionBindingPromise;
    } catch (err) {
      throw err instanceof Error ? err : new Error(String(err));
    }
    if (this.extensionBindingError) {
      throw this.extensionBindingError instanceof Error
        ? this.extensionBindingError
        : new Error(String(this.extensionBindingError));
    }
  }

  private shouldWaitForExtensions(type: string): boolean {
    return type === "prompt"
      || type === "steer"
      || type === "follow_up"
      || type === "handoff"
      || type === "get_commands"
      || type === "execute_slash_command"
      || type === "goal";
  }

  private async withFinalRunningNotification<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } finally {
      this.resetIdleTimer();
      notifyRunningChange();
    }
  }

  private async shutdownAfterCommittedFork(newSessionId: string): Promise<void> {
    try {
      await this.shutdown();
    } catch (error) {
      // The forked session is already persisted. Cleanup failures must not
      // hide its id from the browser and strand the committed transition.
      console.error(
        `[omp-web] fork created session ${newSessionId}, but wrapper shutdown failed:`,
        error instanceof Error ? error.message : error,
      );
    }
  }

  private applyForcedEmptySystemPrompt(): void {
    if (this.forceEmptySystemPrompt && this.inner.agent.state) {
      this.inner.agent.state.systemPrompt = [];
    }
  }
  /**
   * Goal mode lives server-side so an active goal keeps working through the
   * continuation loop whether or not a browser tab is watching.
   */
  private get goalMode(): GoalModeController {
    if (!this.goalModeController) {
      this.goalModeController = new GoalModeController(this.inner, {
        isBusy: () => this.promptRunning
          || this.handoffRunning
          || this.inner.isStreaming
          || this.inner.isCompacting
          || this.inner.isBashRunning,
        runContinuation: (prompt) => this.runGoalContinuation(prompt),
        onStatusChange: (status) => this.emit({ type: "goal_status", status }),
      });
    }
    return this.goalModeController;
  }

  /**
   * Plan mode lives server-side so `/plan` reaches the same proposal dialog the
   * approved-plan flow already uses; the controller owns the tool-set swap.
   */
  private get planMode(): WebPlanController {
    if (!this.planModeController) {
      this.planModeController = new WebPlanController(this.inner, (title) => this.handlePlanProposal(title));
    }
    return this.planModeController;
  }
  /** Loop mode re-sends prompts through omp's own RPC loop controller. */
  private get loopMode(): WebLoopController {
    if (!this.loopModeController) {
      this.loopModeController = new WebLoopController(this.inner, (event) => this.emit(event));
    }
    return this.loopModeController;
  }

  /**
   * The session's MCP manager for `/mcp reauth` and reconnects. `hasUI: true`
   * defers discovery in the SDK, so this runs it on first need; a manager the
   * SDK already created (deferred startup) is reused, not duplicated.
   */
  private getMcpManager(): Promise<MCPManager | null> {
    const existing = (this.inner as unknown as { mcpManager?: MCPManager | null }).mcpManager;
    if (existing) {
      this.mcpManager = existing;
      return Promise.resolve(existing);
    }
    if (this.mcpManagerLoading) return this.mcpManagerLoading;
    this.mcpManagerLoading = (async () => {
      const { discoverAndLoadMCPTools } = await import("@oh-my-pi/pi-coding-agent/mcp/loader");
      const settings = await getSettingsForCwd(this.cwd);
      const authStorage = (this.inner.modelRegistry as unknown as { authStorage: import("@oh-my-pi/pi-coding-agent").AuthStorage }).authStorage;
      const { manager } = await discoverAndLoadMCPTools(this.cwd, {
        authStorage,
        enableProjectConfig: true,
        settings,
      });
      this.mcpManager = manager;
      (this.inner as unknown as { mcpManager?: MCPManager | null }).mcpManager = manager;
      return manager;
    })();
    return this.mcpManagerLoading;
  }

  /**
   * Send one goal continuation turn. It is a hidden custom message rather than
   * a prompt so it does not appear as something the operator typed, but the
   * browser must still see the session go busy, exactly as for a real prompt.
   */
  private async runGoalContinuation(prompt: string): Promise<void> {
    this.promptRunning = true;
    notifyRunningChange();
    try {
      await this.inner.promptCustomMessage({
        customType: "goal-continuation",
        content: prompt,
        display: false,
        attribution: "user",
      });
    } catch (error) {
      this.emit({
        type: "prompt_error",
        errorMessage: error instanceof Error ? error.message : String(error),
      });
      throw error;
    } finally {
      this.promptRunning = false;
      this.resetIdleTimer();
      this.emit({ type: "prompt_done" });
      notifyRunningChange();
    }
  }

  private syncPlanModeFromSession(): void {
    let state = this.inner.getPlanModeState?.();
    if (!state) {
      const entries = this.inner.sessionManager.getEntries() as Array<{
        type?: string;
        mode?: string;
        data?: Record<string, unknown>;
      }>;
      let persistedMode: (typeof entries)[number] | undefined;
      for (let index = entries.length - 1; index >= 0; index -= 1) {
        if (entries[index]?.type !== "mode_change") continue;
        persistedMode = entries[index];
        break;
      }
      const planFilePath = persistedMode?.data?.planFilePath;
      if (persistedMode?.mode === "plan" && typeof planFilePath === "string" && planFilePath.length > 0) {
        state = {
          enabled: true,
          planFilePath,
          workflow: persistedMode.data?.workflow === "iterative" ? "iterative" : "parallel",
          reentry: true,
        };
        this.inner.setPlanModeState?.(state);
      }
    }

    if (state?.enabled) {
      this.inner.setPlanProposalHandler?.((title) => this.handlePlanProposal(title));
    }
  }

  private async handlePlanProposal(title: string): Promise<{
    content: Array<{ type: "text"; text: string }>;
    details?: unknown;
  }> {
    const state = this.inner.getPlanModeState?.();
    if (!state?.enabled || !this.inner.preparePlanForReview) {
      throw new Error("Plan mode is not active.");
    }

    const review = await this.inner.preparePlanForReview(title);
    const planFilePath = review.details?.planFilePath;
    const resolvedTitle = review.details?.title;
    if (!planFilePath || !resolvedTitle) {
      throw new Error("The proposed plan could not be resolved.");
    }

    const planContent = await readPlanFile(planFilePath, {
      cwd: this.cwd,
      localProtocolOptions: {
        getArtifactsDir: () => this.inner.sessionManager.getArtifactsDir(),
        getSessionId: () => this.inner.sessionManager.getSessionId(),
      },
    });
    if (!planContent?.trim()) {
      throw new Error(`Plan file not found at ${planFilePath}`);
    }

    const responseValue = await this.requestExtensionUi(
      { method: "plan_review", title: resolvedTitle, planFilePath, planContent },
      JSON.stringify({ action: "refine" }),
      (response) => "value" in response ? response.value : JSON.stringify({ action: "refine" }),
    );
    let choice: { action?: unknown; feedback?: unknown } = {};
    try {
      choice = JSON.parse(responseValue) as { action?: unknown; feedback?: unknown };
    } catch {
      // Treat malformed or stale browser responses as a request to keep planning.
    }

    const details = { planFilePath, title: resolvedTitle, planExists: true };
    if (choice.action === "approve") {
      this.inner.setPlanReferencePath?.(planFilePath);
      this.inner.setPlanProposalHandler?.(null);
      this.inner.setPlanModeState?.(undefined);
      this.inner.sessionManager.appendModeChange("none");
      return {
        content: [{
          type: "text",
          text: `Plan approved at ${planFilePath}. Plan mode exited; proceed with the implementation.`,
        }],
        details,
      };
    }

    if (state.planFilePath !== planFilePath) {
      this.inner.setPlanModeState?.({ ...state, planFilePath });
      this.inner.sessionManager.appendModeChange("plan", { planFilePath });
    }
    const feedback = typeof choice.feedback === "string" ? choice.feedback.trim() : "";
    return {
      content: [{
        type: "text",
        text: [
          "Plan refinement requested.",
          feedback ? `User feedback:\n${feedback}` : "",
          `Update the plan file, then write ${resolvedTitle} to xd://propose again when ready.`,
        ].filter(Boolean).join("\n\n"),
      }],
      details,
    };
  }


  syncSessionIdentity(): void {
    const registry = globalThis.__ompSessions;
    const currentId = this.sessionId;
    if (!registry || registry.get(currentId) === this) return;
    let moved = false;
    for (const [id, session] of registry) {
      if (session !== this) continue;
      registry.delete(id);
      moved = true;
    }
    if (!moved) return;
    registry.set(currentId, this);
    if (this.sessionFile) cacheSessionPath(currentId, this.sessionFile);
    invalidateSessionListCache();
    // Existing streams still hold this wrapper after its registry key moves.
    for (const listener of this.listeners) listener({ type: "session_changed", sessionId: currentId, runtimeId: this.runtimeId });
  }

  private emit(event: AgentEvent): void {
    this.syncSessionIdentity();
    for (const l of this.listeners) l(event);
  }

  private resetIdleTimer(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (this.isRunning()) {
        this.resetIdleTimer();
        return;
      }
      void this.shutdown().catch((error) => {
        console.error("[pi-web] failed to shut down idle session:", error instanceof Error ? error.message : error);
      });
    }, 10 * 60 * 1000);
  }

  private persistBashOnlySession(): void {
    const manager = this.inner.sessionManager;
    const sessionFile = manager.getSessionFile();
    if (!sessionFile || existsSync(sessionFile)) return;

    const header = manager.getHeader();
    if (!header) return;

    const content = [header, ...manager.getEntries()]
      .map((entry) => JSON.stringify(entry))
      .join("\n") + "\n";
    writeFileSync(sessionFile, content, { encoding: "utf8", flag: "wx" });

    // omp normally delays the first flush until an assistant message exists.
    // A leading shell command has no assistant message, so mark this SDK
    // manager as flushed after writing its own generated entries.
    (manager as unknown as { flushed: boolean }).flushed = true;
    cacheSessionPath(this.inner.sessionId, sessionFile);
  }

  onEvent(listener: EventListener): () => void {
    this.listeners.push(listener);
    for (const event of this.pendingUiRequests.values()) listener(event);
    return () => {
      const i = this.listeners.indexOf(listener);
      if (i !== -1) this.listeners.splice(i, 1);
    };
  }

  onDestroy(cb: () => void): void {
    this.onDestroyCallback = cb;
  }

  private async gitRoot(): Promise<string | null> {
    if (this.turnBaselineDir) return this.turnBaselineDir;
    try {
      const { stdout } = await execFileAsync("git", ["-C", this.cwd, "rev-parse", "--show-toplevel"], {
        timeout: 5_000,
        maxBuffer: 1024 * 1024,
      });
      const root = stdout.trim();
      if (root) this.turnBaselineDir = root;
      return root || null;
    } catch {
      return null;
    }
  }

  /**
   * Pre-turn baseline: the git-dirty files (modified/added/deleted/untracked)
   * plus their current bytes, captured before a prompt runs. Bounded — 100
   * files / 40 MB — so a huge dirty tree cannot stall the prompt.
   */
  private async captureTurnBaseline(): Promise<void> {
    try {
      const root = await this.gitRoot();
      if (!root) return;
      const files = new Map<string, { bytes: Buffer | null; status: string }>();
      const { stdout } = await execFileAsync("git", ["-C", root, "status", "--porcelain"], {
        timeout: 15_000,
        maxBuffer: 8 * 1024 * 1024,
      });
      let bytesTotal = 0;
      for (const line of stdout.split("\n")) {
        if (!line) continue;
        const status = line.slice(0, 2).trim() || "?";
        const rawPath = line.slice(3).replace(/^"(.*)"$/, (_, inner) => inner.replace(/\\(.)/g, "$1"));
        const filePath = resolve(root, rawPath);
        if (!filePath.startsWith(root + "/") && filePath !== root) continue;
        if (files.size >= 100 || bytesTotal >= 40 * 1024 * 1024) break;
        let bytes: Buffer | null = null;
        try {
          if (existsSync(filePath)) {
            bytes = readFileSync(filePath);
            bytesTotal += bytes.length;
          }
        } catch {
          bytes = null;
        }
        files.set(filePath, { bytes, status });
      }
      this.turnBaselineRing.push(files);
      if (this.turnBaselineRing.length > 12) this.turnBaselineRing.shift();
      if (this.turnBaselineStartUserCount === null && this.inner.sessionFile) {
        this.turnBaselineStartUserCount = countUserMessages(this.inner.sessionFile);
      }
    } catch {
      // Baselines are best-effort; rewind simply degrades to git checkout.
    }
  }

  /**
   * Rewinds `filePath` to its state at the start of the turn opened by the
   * `turnEntryId` user message. Only the *latest* turn that touched the file
   * may rewind it. Clean pre-turn files restore through git; dirty ones come
   * back from the baseline ring.
   */
  async rewindTurnFile(turnEntryId: string, filePath: string): Promise<{ restored: boolean; method: string }> {
    const resolvedPath = resolve(filePath);
    const ordinal = this.inner.sessionFile ? countUserMessages(this.inner.sessionFile, turnEntryId) : 0;
    const start = this.turnBaselineStartUserCount ?? 0;
    const ringIndex = ordinal - start - 1;
    const baseline = ringIndex >= 0 ? this.turnBaselineRing[ringIndex] : undefined;
    if (baseline && baseline.has(resolvedPath)) {
      // A later turn also touched the file — the newer baseline owns it.
      for (let later = ringIndex + 1; later < this.turnBaselineRing.length; later += 1) {
        if (this.turnBaselineRing[later].has(resolvedPath)) {
          return { restored: false, method: "stale" };
        }
      }
      const entry = baseline.get(resolvedPath)!;
      if (entry.bytes === null) {
        try { rmSync(resolvedPath, { force: true }); } catch { /* absent already */ }
      } else {
        writeFileSync(resolvedPath, entry.bytes);
      }
      return { restored: true, method: "baseline" };
    }

    // Never dirty before the turn → restore the committed version (or remove
    // a file the turn created).
    const root = await this.gitRoot();
    if (!root) return { restored: false, method: "no-git" };
    try {
      const before = existsSync(resolvedPath) ? readFileSync(resolvedPath, "utf8") : null;
      const tracked = await execFileAsync("git", ["-C", root, "cat-file", "-e", `HEAD:${escapeGitPath(resolvedPath, root)}`])
        .then(() => true).catch(() => false);
      if (tracked) {
        await execFileAsync("git", ["-C", root, "checkout", "--", relativeGitPath(resolvedPath, root)], { timeout: 10_000 });
      } else if (before !== null) {
        rmSync(resolvedPath, { force: true });
      }
      const after = existsSync(resolvedPath) ? readFileSync(resolvedPath, "utf8") : null;
      if (before !== after) return { restored: true, method: tracked ? "git-checkout" : "removed" };
      return { restored: false, method: "unchanged" };
    } catch (error) {
      return { restored: false, method: `failed: ${error instanceof Error ? error.message : String(error)}` };
    }
  }

  /** Turn change cards for the panel, straight from the session transcript. */
  async turnChanges(): Promise<ReturnType<typeof groupTurnChanges>> {
    try {
      if (!this.inner.sessionFile) return [];
      const entries = readFileSync(this.inner.sessionFile, "utf8")
        .split("\n").filter(Boolean).map((line) => {
          try { return JSON.parse(line); } catch { return null; }
        }).filter(Boolean);
      return groupTurnChanges(entries as never);
    } catch {
      return [];
    }
  }

  async send(command: Record<string, unknown>): Promise<unknown> {
    this.resetIdleTimer();
    const type = command.type as string;
    if (this.shouldWaitForExtensions(type)) await this.waitForExtensionsBound();
    if (this.handoffRunning && HANDOFF_ALLOWED_COMMAND_TYPES[type] !== true) {
      throw new Error("Cannot modify the session while a handoff is in progress");
    }
    if (type === "prompt" || type === "steer" || type === "follow_up") {
      this.syncPlanModeFromSession();
    }

    if (type === "prompt" || type === "steer" || type === "follow_up") {
      const imageError = validateAgentImages(command.images);
      if (imageError) throw new Error(imageError);
    }

    switch (type) {
      case "prompt": {
        if (this.inner.isBashRunning) {
          throw new Error("Cannot send a prompt while a shell command is running");
        }
        const message = command.message as string;
        const promptImages = command.images as Array<{ type: "image"; data: string; mimeType: string }> | undefined;
        const streamingBehavior = command.streamingBehavior as "steer" | "followUp" | undefined;
        // TUI parity (omp's input controller): submitting a configured continue
        // shortcut (`.` / `c` by default) resumes the agent instead of sending
        // the text to the model. The steer gate matches the TUI exactly: a steer
        // carrying images is a real submission, never a resume, and a follow-up
        // is never a shortcut. The answering flag is always false: omp-web has
        // no guided-goal interviews, so a shortcut is a shortcut here.
        const resumeInstead = isContinueShortcut(this.inner.settings, message, false)
          && (streamingBehavior === undefined || (streamingBehavior === "steer" && !promptImages?.length));
        // A turn the operator asked for means the next continuation is wanted,
        // and supersedes one already scheduled.
        this.goalMode.onUserPrompt();
        // Fire and forget — events come via subscribe
        this.promptRunning = true;
        notifyRunningChange();
        if (resumeInstead) {
          // Resume writes no user message to the session file, so the browser
          // would drop the user's `.` / `c` bubble on the reload after the run.
          // Announce the resume so it can show a synthesized "Continue" row.
          this.emit({ type: "continue_shortcut", text: message } as unknown as AgentEvent);
        }
        const run = resumeInstead
          ? this.inner.resume()
          : this.inner.prompt(message, {
            ...(promptImages?.length ? { images: promptImages } : {}),
            ...(streamingBehavior ? { streamingBehavior } : {}),
            userInitiated: true,
          });
        if (!resumeInstead) void this.captureTurnBaseline();
        run.then(() => {
          this.promptRunning = false;
          this.resetIdleTimer();
          if (!streamingBehavior) this.emit({ type: "prompt_done" });
          notifyRunningChange();
        }).catch((error) => {
          this.promptRunning = false;
          this.resetIdleTimer();
          invalidateSessionListCache();
          this.emit({
            type: "prompt_error",
            errorMessage: error instanceof Error ? error.message : String(error),
          });
          if (!streamingBehavior) this.emit({ type: "prompt_done" });
          notifyRunningChange();
        });
        return null;
      }

      case "abort":
        this.goalMode.onAbort();
        await this.withFinalRunningNotification(() => this.inner.abort());
        return null;

      case "get_state": {
        const model = this.inner.model;
        const contextUsage = this.inner.getContextUsage();
        return {
          sessionId: this.inner.sessionId,
          runtimeId: this.runtimeId,
          sessionFile: this.inner.sessionFile ?? "",
          isStreaming: this.inner.isStreaming,
          isPromptRunning: this.promptRunning,
          isBashRunning: this.inner.isBashRunning,
          isCompacting: this.inner.isCompacting,
          isHandoffRunning: this.handoffRunning,
          autoCompactionEnabled: this.inner.autoCompactionEnabled,
          autoRetryEnabled: this.inner.autoRetryEnabled,
          model: model ? { id: model.id, provider: model.provider } : undefined,
          messageCount: 0,
          pendingMessageCount: this.inner.queuedMessageCount,
          queuedMessages: {
            steering: [...this.inner.getQueuedMessages().steering],
            followUp: [...this.inner.getQueuedMessages().followUp],
          },
          contextUsage: contextUsage
            ? { percent: contextUsage.percent, contextWindow: contextUsage.contextWindow, tokens: contextUsage.tokens }
            : null,
          systemPrompt: [this.inner.agent.state?.systemPrompt ?? ""].flat().join("\n"),
          thinkingLevel: this.inner.agent.state?.thinkingLevel ?? "off",
          configuredThinkingLevel: this.inner.configuredThinkingLevel() ?? "off",
          extensionStatuses: this.getExtensionStatuses(),
          extensionWidgets: this.getExtensionWidgets(),
          subagents: this.getSubagentSnapshots(),
          // omp's live plan for the active branch. The browser needs it after a
          // refresh: the transcript may be compacted away, and `todo view` is
          // not a state mutation the client can replay.
          todoPhases: this.inner.getTodoPhases?.() ?? [],
          goal: this.goalMode.getStatus(),
        };
      }
      case "get_subagents":
        return { subagents: this.getSubagentSnapshots() };

      case "get_subagent_messages": {
        const selector = command as {
          subagentId?: string;
          sessionFile?: string;
          fromByte?: number;
        };
        const transcriptFile = this.subagents.resolveSessionFile(selector);
        return readRpcSubagentTranscript(transcriptFile, selector.fromByte);
      }


      case "set_model": {
        const { provider, modelId, role } = command as { provider: string; modelId: string; role?: string };
        // modelRegistry.find() takes (provider, modelId) as two arguments — passing a
        // pre-joined "provider/modelId" selector leaves modelId undefined and throws
        // inside the SDK before we ever get a chance to report "model not found".
        let model = this.inner.modelRegistry.find(provider, modelId);
        if (!model) {
          await this.inner.modelRegistry.refresh("offline");
          model = this.inner.modelRegistry.find(provider, modelId);
        }
        if (!model) throw new Error(`Model not found: ${provider}/${modelId}`);
        // omp records the role a model change came from, so the transcript and
        // the `/model` carousel agree on which role is currently driving.
        await this.inner.setModel(model, role);
        invalidateModelsCache();
        invalidateSessionListCache();
        return { id: model.id, provider: model.provider, ...(role ? { role } : {}) };
      }

      case "set_role_model": {
        const role = command.role as string;
        const model = this.inner.resolveRoleModel(role);
        if (!model) throw new Error(`No model configured for role "${role}"`);
        await this.inner.setModel(model, role);
        invalidateModelsCache();
        invalidateSessionListCache();
        return { id: model.id, provider: model.provider, role };
      }

      case "fork": {
        if (this.inner.isBashRunning) {
          throw new Error("Cannot fork while a shell command is running");
        }
        const sessionManager = this.inner.sessionManager;
        const entryId = resolveForkEntryId(
          sessionManager.getBranch() as ForkBranchEntry[],
          command.entryId,
        );
        if (!entryId) throw new Error("No user message to fork from yet");
        const currentSessionFile = this.inner.sessionFile;

        if (!currentSessionFile) return { cancelled: true };

        const entry = sessionManager.getEntry(entryId);
        if (!entry) throw new Error("Invalid entry ID for forking");

        const sessionDir = sessionManager.getSessionDir();
        let newSessionFile: string;

        if (!entry.parentId) {
          // Fork before the first message: create an empty session linked to this one
          const newManager = SessionManager.create(sessionManager.getCwd(), sessionDir);
          await newManager.newSession({ parentSession: currentSessionFile });
          await newManager.ensureOnDisk();
          newSessionFile = newManager.getSessionFile() as string;
        } else {
          // Fork after some history: copy path up to (but not including) the fork point
          const sourceManager = await SessionManager.open(currentSessionFile, sessionDir);
          const forkedPath = sourceManager.createBranchedSession(entry.parentId);
          if (!forkedPath) throw new Error("Failed to create forked session");
          newSessionFile = forkedPath;
        }

        const newSessionId = (await SessionManager.open(newSessionFile, sessionDir)).getSessionId();
        cacheSessionPath(newSessionId, newSessionFile);
        invalidateSessionListCache();
        await this.shutdownAfterCommittedFork(newSessionId);
        return { cancelled: false, newSessionId };
      }

      case "handoff": {
        // omp 18 made handoff in-place: it summarizes the conversation into a
        // handoff document and commits that as this session's compaction entry
        // instead of minting a replacement session. It still rewrites history
        // behind a oneshot model call, so it must not run while a prompt is
        // streaming or any other work owns the session.
        if (this.handoffRunning || this.promptRunning || this.inner.isStreaming || this.inner.isCompacting || this.inner.isBashRunning) {
          throw new Error("Cannot hand off while the session is busy");
        }
        const customInstructions = command.customInstructions as string | undefined;
        this.handoffRunning = true;
        notifyRunningChange();
        try {
          // No result means the handoff was cancelled; the session is untouched.
          const result = await this.inner.handoff(customInstructions);
          if (!result) return { cancelled: true };
          // The session id and file are unchanged, so only the cached listing
          // (modified time, token counts) has gone stale.
          invalidateSessionListCache();
          return { cancelled: false };
        } finally {
          this.handoffRunning = false;
          notifyRunningChange();
        }
      }

      case "navigate_tree": {
        if (this.inner.isBashRunning) {
          throw new Error("Cannot navigate while a shell command is running");
        }
        const result = await this.inner.navigateTree(command.targetId as string, {});
        return { cancelled: result.cancelled };
      }

      case "set_thinking_level": {
        const level = command.level as string;
        this.inner.setThinkingLevel(level);
        // setThinkingLevel clamps xhigh→high for models where supportsXhigh()===false.
        // If the model has DeepSeek thinking compat (reasoningEffortMap maps xhigh→max),
        // force the state back so the compat layer can use it correctly.
        if (level === "xhigh" && (this.inner.model as { compat?: { thinkingFormat?: string } } | null)?.compat?.thinkingFormat === "deepseek" && this.inner.agent?.state) {
          this.inner.agent.state.thinkingLevel = "xhigh";
        }
        invalidateSessionListCache();
        return null;
      }

      case "compact": {
        try {
          return await this.withFinalRunningNotification(() =>
            this.inner.compact(command.customInstructions as string | undefined)
          );
        } finally {
          invalidateSessionListCache();
        }
      }

      case "set_session_name": {
        const name = (command.name as string | undefined)?.trim();
        if (!name) throw new Error("Session name cannot be empty");
        await this.inner.sessionManager.setSessionName(name, "user");
        invalidateSessionListCache();
        return null;
      }

      case "get_session_stats": {
        return {
          ...this.inner.getSessionStats(),
          sessionName: this.inner.sessionManager.getSessionName(),
        };
      }

      case "get_last_assistant_text": {
        return { text: this.inner.getLastAssistantText() ?? "" };
      }

      case "set_auto_compaction": {
        this.inner.setAutoCompactionEnabled(command.enabled as boolean);
        return null;
      }

      case "clear_queue": {
        // Full clear only: omp has no single-item dequeue, and clear+requeue
        // races against the agent loop pulling messages mid-flight.
        const cleared = this.inner.clearQueue();
        const toText = (message: unknown): string =>
          typeof message === "string" ? message : String((message as { text?: string })?.text ?? "");
        return {
          steering: cleared.steering.map(toText),
          followUp: cleared.followUp.map(toText),
        };
      }

      case "steer": {
        const steerMessage = command.message as string;
        const steerImages = command.images as Array<{ type: "image"; data: string; mimeType: string }> | undefined;
        // TUI parity: a bare continue shortcut steered at a running turn
        // resumes the run instead of delivering the "." as a steering message.
        if (isContinueShortcut(this.inner.settings, steerMessage, false) && !steerImages?.length) {
          await this.inner.resume();
          return null;
        }
        await this.inner.steer(steerMessage, steerImages?.length ? steerImages : undefined);
        return null;
      }

      case "follow_up": {
        const followImages = command.images as Array<{ type: "image"; data: string; mimeType: string }> | undefined;
        await this.inner.followUp(command.message as string, followImages?.length ? followImages : undefined);
        return null;
      }

      case "get_tools": {
        const active = new Set<string>(this.inner.getActiveToolNames());
        return listTools(this.inner).map((t) => ({
          name: t.name,
          description: t.description,
          active: active.has(t.name),
        }));
      }

      case "get_commands": {
        return { commands: await getAvailableSlashCommands(this.inner) };
      }

      case "goal": {
        return await this.goalMode.handleCommand((command.args as string | undefined) ?? "");
      }

      case "execute_slash_command": {
        const output: string[] = [];
        const result: AcpBuiltinSlashCommandResult = await executeAcpBuiltinSlashCommand(command.message as string, {
          session: this.inner as never,
          sessionManager: this.inner.sessionManager,
          settings: this.inner.settings,
          cwd: this.cwd,
          output: (text) => {
            output.push(text);
          },
          // A command that changed what is available (skills reload, /mcp add)
          // re-advertises the palette to the browser instead of leaving it stale.
          refreshCommands: () => {
            this.emit({
              type: "available_commands_update",
              commands: [],
            } as unknown as AgentEvent);
          },
          reloadPlugins: async () => {
            await this.waitForExtensionsBound();
            this.extensionStatuses.clear();
            this.extensionWidgets.clear();
            await this.inner.reload();
            await this.inner.refreshSkills?.();
            this.applyForcedEmptySystemPrompt();
            invalidateModelsCache();
          },
          // /mcp reauth: reconnect the live manager server so the fresh
          // credential applies without a session restart.
          mcpManager: await this.getMcpManager() ?? undefined,
          reconnectMcpServer: async (mcpName, selected) => {
            const manager = await this.getMcpManager();
            if (!manager) return undefined;
            const state = await reconnectMcpManagerServer(manager, mcpName, selected);
            if (state) await this.inner.refreshMCPTools?.(manager.getTools());
            return state;
          },
          // /plan enters and leaves through the controller that owns the
          // tool-set swap and the proposal handler lifetime.
          setPlanMode: (enabled) => this.planMode.setEnabled(enabled),
          // /loop and /goal run through omp's own RPC controllers, matching
          // `omp --mode rpc`; /goal keeps its existing browser controller for
          // show/pause/resume but delegates loop to the SDK.
          runLoopCommand: (args) => this.loopMode.command(args),
          runGoalCommand: async (args) => {
            const goalResult = await this.goalMode.handleCommand(args);
            return goalResult as { message?: string; prompt?: string };
          },
          startGuidedGoal: async (initial) => {
            // The interview flow belongs to omp's goal controller; without the
            // full controller wired, fall back to treating the objective as a
            // direct goal set.
            const result = await this.goalMode.handleCommand(`set ${initial}`);
            return result.prompt ?? "";
          },
          runCommandInBackground: (task) => {
            // MCP reauth waits on a browser flow for up to five minutes; run it
            // detached so the serialized command queue stays free for `abort`.
            void task().catch(() => {});
          },
        });
        if (result === false) return { handled: false, output };
        return {
          handled: true,
          output,
          ...("prompt" in result ? { prompt: result.prompt } : {}),
        };
      }


      case "set_tools": {
        const toolNames = command.toolNames as string[];
        this.setForceEmptySystemPrompt(toolNames.length === 0);
        await this.inner.setActiveToolsByName(
          this.goalMode.reconcileToolNames(withExtensionTools(this.inner, toolNames)),
        );
        this.applyForcedEmptySystemPrompt();
        return null;
      }

      case "reload": {
        await this.waitForExtensionsBound();
        this.extensionStatuses.clear();
        this.extensionWidgets.clear();
        await this.inner.reload();
        await this.inner.refreshSkills?.();
        this.applyForcedEmptySystemPrompt();
        invalidateModelsCache();
        return { success: true };
      }

      case "reload_mcp": {
        // `session.reloadMCPServers()` disconnects every configured server,
        // rediscovers configs (mcp.json as just written) and rebinds the MCP
        // tools, so the next prompt carries the new servers. Resolves
        // undefined when the session borrows or disables MCP.
        const result = await this.inner.reloadMCPServers?.();
        invalidateModelsCache();
        return {
          success: true,
          connected: result?.connectedServers ?? [],
          errors: result ? Object.fromEntries(result.errors) : {},
        };
      }

      case "abort_compaction": {
        this.inner.abortCompaction();
        return null;
      }

      case "extension_ui_response": {
        this.resolveExtensionUiResponse(command as ExtensionUiResponse);
        return null;
      }

      case "extension_ui_input": {
        this.handleExtensionUiInput(command.id as string, command.data as string);
        return null;
      }

      case "set_auto_retry": {
        this.inner.setAutoRetryEnabled(command.enabled as boolean);
        return null;
      }

      case "bash": {
        if (this.promptRunning || this.inner.isStreaming || this.inner.isCompacting || this.inner.isBashRunning) {
          throw new Error("Cannot run a shell command while the session is busy");
        }
        const execution = this.inner.executeBash(
          command.command as string,
          // Live output: the SDK calls back with decoded chunks while the
          // command runs; forward them so the browser can stream the panel
          // (and follow it) instead of waiting for the final result.
          (chunk) => {
            if (chunk) this.emit({ type: "bash_output", text: chunk } as unknown as AgentEvent);
          },
          { excludeFromContext: command.excludeFromContext as boolean | undefined },
        );
        notifyRunningChange();
        try {
          const result = await execution;
          this.persistBashOnlySession();
          return result;
        } finally {
          this.resetIdleTimer();
          invalidateSessionListCache();
          notifyRunningChange();
        }
      }

      case "abort_bash": {
        this.inner.abortBash();
        return null;
      }

      default:
        throw new Error(`Unsupported command: ${type}`);
    }
  }

  /** Resume an interrupted run, for the auto-resume sweep after a server restart. */
  async resumeInterrupted(): Promise<void> {
    if (this.promptRunning || this.inner.isStreaming) return;
    this.promptRunning = true;
    notifyRunningChange();
    try {
      await this.inner.resume();
    } finally {
      this.promptRunning = false;
      notifyRunningChange();
    }
  }

  destroy(): void {
    if (!this._alive) return;
    this._alive = false;
    const finalIds = globalThis.__ompFinalSessionIds ??= new Map<string, string>();
    finalIds.set(this.runtimeId, this.sessionId);
    // A bounded continuation record, never a historical-session alias.
    while (finalIds.size > 1024) finalIds.delete(finalIds.keys().next().value!);
    if (this.idleTimer) clearTimeout(this.idleTimer);
    if (this.inner.isBashRunning) this.inner.abortBash();
    this.unsubscribe?.();
    this.goalModeController?.dispose();
    this.subagents.dispose();
    this.subagentHistory.clear();
    for (const pending of this.pendingUiResponses.values()) pending.cancel();
    for (const id of Array.from(this.activeCustomUis.keys())) this.closeCustomUi(id, undefined);
    this.pendingUiResponses.clear();
    this.pendingUiRequests.clear();
    try {
      void this.inner.dispose?.();
    } finally {
      try {
        // Runtime fallback can move this wrapper away from its startup ID.
        // Remove only this instance, preserving separately reopened sessions.
        for (const [id, session] of globalThis.__ompSessions ?? []) {
          if (session === this) globalThis.__ompSessions?.delete(id);
        }
        this.onDestroyCallback?.();
      } finally {
        notifyRunningChange();
      }
    }
  }

  async shutdown(): Promise<void> {
    if (this.shutdownPromise) return this.shutdownPromise;
    if (!this._alive) return;

    this.shutdownPromise = (async () => {
      try {
        try {
          await this.waitForExtensionsBound();
        } catch (error) {
          console.error(
            "[pi-web] extension binding failed before session shutdown:",
            error instanceof Error ? error.message : error,
          );
        }
        await this.inner.extensionRunner?.emit?.({ type: "session_shutdown", reason: "quit" });
      } finally {
        this.destroy();
      }
    })();
    return this.shutdownPromise;
  }

  private resolveExtensionUiResponse(response: ExtensionUiResponse): void {
    const pending = this.pendingUiResponses.get(response.id);
    if (!pending) return;
    pending.resolve(response);
  }

  private getExtensionStatuses(): Array<{ key: string; text: string }> {
    return Array.from(this.extensionStatuses, ([key, text]) => ({ key, text }));
  }

  private getExtensionWidgets(): ExtensionWidgetItem[] {
    return Array.from(this.extensionWidgets.values());
  }

  private getCustomUiWidth(options: unknown): number {
    if (!options || typeof options !== "object") return DEFAULT_CUSTOM_UI_COLUMNS;
    const overlayOptions = (options as { overlayOptions?: unknown }).overlayOptions;
    const resolved = typeof overlayOptions === "function" ? overlayOptions() : overlayOptions;
    if (!resolved || typeof resolved !== "object") return DEFAULT_CUSTOM_UI_COLUMNS;
    const width = (resolved as { width?: unknown }).width;
    return typeof width === "number" && Number.isFinite(width)
      ? Math.max(40, Math.min(140, Math.round(width)))
      : 92;
  }

  private emitCustomUiRender(id: string, custom: ActiveCustomUi): void {
    let lines: string[];
    try {
      lines = custom.component.render(custom.width);
    } catch (error) {
      lines = [`Extension custom UI render failed: ${error instanceof Error ? error.message : String(error)}`];
    }
    const event = {
      type: "extension_ui_request",
      id,
      method: "custom",
      lines,
    } as ExtensionUiRequest as AgentEvent;
    this.pendingUiRequests.set(id, event);
    this.emit(event);
  }

  private closeCustomUi(id: string, value: unknown): void {
    const custom = this.activeCustomUis.get(id);
    if (!custom || custom.settled) return;
    custom.settled = true;
    this.activeCustomUis.delete(id);
    this.pendingUiRequests.delete(id);
    try {
      custom.component.dispose?.();
    } catch {
      // Ignore dispose errors from extension UI components.
    }
    this.emit({
      type: "extension_ui_request",
      id,
      method: "custom",
      lines: [],
      closed: true,
    } as ExtensionUiRequest as AgentEvent);
    custom.resolve(value);
  }

  private handleExtensionUiInput(id: string, data: string): void {
    const custom = this.activeCustomUis.get(id);
    if (!custom || typeof data !== "string") return;
    try {
      custom.component.handleInput?.(data);
      if (this.activeCustomUis.has(id)) this.emitCustomUiRender(id, custom);
    } catch (error) {
      this.closeCustomUi(id, undefined);
      this.emit({
        type: "extension_error",
        extensionPath: `custom-ui:${id}`,
        event: "custom_ui_input",
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private requestExtensionCustomUi<T>(
    factory: unknown,
    options?: unknown,
  ): Promise<T> {
    if (typeof factory !== "function") return Promise.resolve(undefined as T);

    const id = randomUUID();
    const width = this.getCustomUiWidth(options);

    return new Promise<T>((resolve) => {
      let completed = false;
      const tui = createHeadlessCustomUiTui(
        () => {
          const custom = this.activeCustomUis.get(id);
          if (custom) this.emitCustomUiRender(id, custom);
        },
        width,
      );
      const finish = (value: T) => {
        if (completed) return;
        completed = true;
        resolve(value);
      };
      const done = (value: T) => {
        if (this.activeCustomUis.has(id)) {
          this.closeCustomUi(id, value);
        } else {
          finish(value);
        }
      };

      Promise.resolve()
        .then(() => factory(tui, PLAIN_TEXT_THEME, CUSTOM_UI_KEYBINDINGS, done))
        .then((component) => {
          if (completed) {
            try {
              (component as CustomUiComponent | undefined)?.dispose?.();
            } catch {
              // Ignore dispose errors from a component completed before mounting.
            }
            return;
          }
          if (!component || typeof component !== "object" || typeof (component as CustomUiComponent).render !== "function") {
            finish(undefined as T);
            return;
          }
          const custom: ActiveCustomUi = {
            component: component as CustomUiComponent,
            width,
            resolve: (value) => finish(value as T),
            settled: false,
          };
          this.activeCustomUis.set(id, custom);
          this.emitCustomUiRender(id, custom);
        })
        .catch((error) => {
          if (completed) return;
          this.emit({
            type: "extension_error",
            extensionPath: `custom-ui:${id}`,
            event: "custom_ui",
            error: error instanceof Error ? error.message : String(error),
          });
          finish(undefined as T);
        });
    });
  }

  private requestExtensionUi<T>(
    request: ExtensionUiRequestBody,
    defaultValue: T,
    parseResponse: (response: ExtensionUiResponse) => T,
    timeout?: number,
    signal?: AbortSignal,
  ): Promise<T> {
    if (signal?.aborted) return Promise.resolve(defaultValue);

    const id = randomUUID();
    const fullRequest = {
      type: "extension_ui_request",
      id,
      ...request,
      ...(timeout ? { timeout, expiresAt: Date.now() + timeout } : {}),
    };

    return new Promise((resolve) => {
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => {
        if (timeoutId) clearTimeout(timeoutId);
        signal?.removeEventListener("abort", onAbort);
        this.pendingUiRequests.delete(id);
        this.pendingUiResponses.delete(id);
      };
      const settle = (value: T) => {
        cleanup();
        resolve(value);
      };
      const onAbort = () => settle(defaultValue);

      if (timeout) timeoutId = setTimeout(() => settle(defaultValue), timeout);
      signal?.addEventListener("abort", onAbort, { once: true });

      this.pendingUiRequests.set(id, fullRequest as AgentEvent);
      this.pendingUiResponses.set(id, {
        resolve: (response) => settle(parseResponse(response)),
        cancel: () => settle(defaultValue),
      });
      this.emit(fullRequest as AgentEvent);
    });
  }

  private createExtensionUiContext(): ExtensionUiContextLike {
    return {
      timeoutStartsOnPresentation: false,
      askDialog: (questions, opts) => this.requestExtensionUi(
        { method: "ask", questions, ...(opts?.timeout ? { timeout: opts.timeout } : {}) },
        undefined,
        (response) => {
          if (!("value" in response)) return undefined;
          try {
            return JSON.parse(response.value) as ExtensionAskDialogResult;
          } catch {
            return undefined;
          }
        },
        opts?.timeout,
        opts?.signal,
      ),
      select: (title, options, opts) => this.requestExtensionUi(
        {
          method: "select",
          title,
          options,
          ...(opts?.timeout !== undefined ? { timeout: opts.timeout } : {}),
          ...(opts?.initialIndex !== undefined ? { initialIndex: opts.initialIndex } : {}),
          ...(opts?.outline !== undefined ? { outline: opts.outline } : {}),
          ...(opts?.helpText !== undefined ? { helpText: opts.helpText } : {}),
          ...(opts?.selectionMarker !== undefined ? { selectionMarker: opts.selectionMarker } : {}),
          ...(opts?.checkedIndices ? { checkedIndices: [...opts.checkedIndices] } : {}),
          ...(opts?.markableCount !== undefined ? { markableCount: opts.markableCount } : {}),
        },
        undefined,
        (response) => "value" in response ? response.value : undefined,
        opts?.timeout,
        opts?.signal,
      ),
      confirm: (title, message, opts) => this.requestExtensionUi(
        { method: "confirm", title, message, ...(opts?.timeout ? { timeout: opts.timeout } : {}) },
        false,
        (response) => "confirmed" in response ? response.confirmed : false,
        opts?.timeout,
        opts?.signal,
      ),
      input: (title, placeholder, opts) => this.requestExtensionUi(
        { method: "input", title, ...(placeholder !== undefined ? { placeholder } : {}), ...(opts?.timeout ? { timeout: opts.timeout } : {}) },
        undefined,
        (response) => "value" in response ? response.value : undefined,
        opts?.timeout,
        opts?.signal,
      ),
      editor: (title, prefill, opts) => this.requestExtensionUi(
        { method: "editor", title, ...(prefill !== undefined ? { prefill } : {}), ...(opts?.timeout ? { timeout: opts.timeout } : {}) },
        undefined,
        (response) => "value" in response ? response.value : undefined,
        opts?.timeout,
        opts?.signal,
      ),
      approve: (prompt, opts) => this.requestExtensionUi(
        {
          method: "approve",
          full: prompt.full,
          compact: prompt.compact,
          ...(prompt.shellCommand !== undefined ? { shellCommand: prompt.shellCommand } : {}),
          ...(prompt.session !== undefined ? { session: prompt.session } : {}),
          ...(prompt.grants && prompt.grants.length > 0
            ? { grants: prompt.grants.map((grant) => ({ scope: grant.scope, always: grant.always, ...(grant.label ? { label: grant.label } : {}) })) }
            : {}),
          ...(opts?.timeout ? { timeout: opts.timeout } : {}),
        },
        // Fail closed: anything but an explicit browser answer is a deny.
        "deny" as ExtensionApprovalAnswerLike,
        (response) => {
          if (!("value" in response)) return "deny" as ExtensionApprovalAnswerLike;
          return parseApprovalAnswer(response.value);
        },
        opts?.timeout,
        opts?.signal,
      ),
      notify: (message, type) => {
        this.emit({
          type: "extension_ui_request",
          id: randomUUID(),
          method: "notify",
          message,
          notifyType: type,
        } as ExtensionUiRequest as AgentEvent);
      },
      onTerminalInput: () => () => {},
      setStatus: (key, text) => {
        if (text === undefined) this.extensionStatuses.delete(key);
        else this.extensionStatuses.set(key, text);
        this.emit({
          type: "extension_ui_request",
          id: randomUUID(),
          method: "setStatus",
          statusKey: key,
          statusText: text,
        } as ExtensionUiRequest as AgentEvent);
      },
      setWorkingMessage: () => {},
      setWorkingVisible: () => {},
      setWorkingIndicator: () => {},
      setHiddenThinkingLabel: () => {},
      setWidget: (key, content, options) => {
        if (content !== undefined && !Array.isArray(content)) return;
        if (content === undefined) {
          this.extensionWidgets.delete(key);
        } else {
          this.extensionWidgets.set(key, {
            key,
            lines: content,
            placement: options?.placement ?? "aboveEditor",
          });
        }
        this.emit({
          type: "extension_ui_request",
          id: randomUUID(),
          method: "setWidget",
          widgetKey: key,
          widgetLines: content,
          widgetPlacement: options?.placement,
        } as ExtensionUiRequest as AgentEvent);
      },
      setFooter: () => {},
      setHeader: () => {},
      setTitle: (title) => {
        this.emit({
          type: "extension_ui_request",
          id: randomUUID(),
          method: "setTitle",
          title,
        } as ExtensionUiRequest as AgentEvent);
      },
      custom: <T = unknown>(factory: unknown, options?: unknown) => this.requestExtensionCustomUi<T>(factory, options),
      pasteToEditor: (text) => {
        this.emit({
          type: "extension_ui_request",
          id: randomUUID(),
          method: "set_editor_text",
          text,
        } as ExtensionUiRequest as AgentEvent);
      },
      setEditorText: (text) => {
        this.emit({
          type: "extension_ui_request",
          id: randomUUID(),
          method: "set_editor_text",
          text,
        } as ExtensionUiRequest as AgentEvent);
      },
      getEditorText: () => "",
      addAutocompleteProvider: () => {},
      setEditorComponent: () => {},
      getEditorComponent: () => undefined,
      get theme() { return PLAIN_TEXT_THEME; },
      getAllThemes: () => [],
      getTheme: () => undefined,
      setTheme: () => ({ success: false, error: "Theme switching is not supported in omp-web extension UI yet" }),
      getToolsExpanded: () => false,
      setToolsExpanded: () => {},
    };
  }
}

// ============================================================================
// Session registry
// ============================================================================

declare global {
  var __ompSessions: Map<string, AgentSessionWrapper> | undefined;
  var __ompFinalSessionIds: Map<string, string> | undefined;
  var __ompStartLocks: Map<string, Promise<{ session: AgentSessionWrapper; realSessionId: string }>> | undefined;
  var __ompStartingSessionCwds: Map<string, number> | undefined;
  var __ompRunningListeners: Set<(ids: string[]) => void> | undefined;
}

function getRegistry(): Map<string, AgentSessionWrapper> {
  if (!globalThis.__ompSessions) {
    globalThis.__ompSessions = new Map();
    const cleanup = () => globalThis.__ompSessions?.forEach((s) => s.destroy());
    process.once("exit", cleanup);
    process.once("SIGINT", cleanup);
    process.once("SIGTERM", cleanup);
  }
  for (const session of globalThis.__ompSessions.values()) {
    if (Object.getPrototypeOf(session) === AgentSessionWrapper.prototype) continue;
    // HMR retains pre-identity wrappers, including their SDK run and listeners.
    // Upgrade only wrapper instances carrying the existing private state.
    if (!Array.isArray(Reflect.get(session, "listeners"))) continue;
    if (!session.runtimeId) Object.defineProperty(session, "runtimeId", { value: `runtime:${randomUUID()}` });
    // The old manager callback deleted the startup ID even after relocation.
    // Current destroy() removes entries by wrapper identity instead.
    Reflect.set(session, "onDestroyCallback", null);
    Object.setPrototypeOf(session, AgentSessionWrapper.prototype);
  }
  return globalThis.__ompSessions;
}

function getLocks(): Map<string, Promise<{ session: AgentSessionWrapper; realSessionId: string }>> {
  if (!globalThis.__ompStartLocks) globalThis.__ompStartLocks = new Map();
  return globalThis.__ompStartLocks;
}

function normalizeRpcCwd(cwd: string): string {
  const resolvedCwd = resolve(cwd);
  try {
    return realpathSync(resolvedCwd);
  } catch {
    return resolvedCwd;
  }
}

function getStartingSessionCwds(): Map<string, number> {
  if (!globalThis.__ompStartingSessionCwds) globalThis.__ompStartingSessionCwds = new Map();
  return globalThis.__ompStartingSessionCwds;
}

function trackStartingSession(cwd: string): () => void {
  const startingCwds = getStartingSessionCwds();
  const key = normalizeRpcCwd(cwd);
  startingCwds.set(key, (startingCwds.get(key) ?? 0) + 1);
  return () => {
    const remaining = (startingCwds.get(key) ?? 1) - 1;
    if (remaining > 0) startingCwds.set(key, remaining);
    else startingCwds.delete(key);
  };
}

export function getFinalRpcSessionId(runtimeId: string): string | undefined {
  return globalThis.__ompFinalSessionIds?.get(runtimeId);
}

export function getRpcSession(sessionId: string): AgentSessionWrapper | undefined {
  const registry = getRegistry();
  // Canonical history IDs never redirect to another transcript. Only an
  // explicit runtime handle follows the wrapper when the SDK changes its ID.
  for (const candidate of [...registry.values()]) {
    if (candidate.isAlive()) candidate.syncSessionIdentity?.();
  }
  const registered = registry.get(sessionId);
  if (registered?.isAlive() && registered.sessionId === sessionId) return registered;
  return [...registry.values()].find(
    (candidate) => candidate.isAlive() && (candidate.sessionId === sessionId || candidate.runtimeId === sessionId),
  );
}

function runtimeMessageText(entry: SessionMessageEntry): string {
  if (entry.message.role === "bashExecution") return "";
  const content = entry.message.content;
  if (typeof content === "string") return content;
  return content
    .map((block) => block.type === "text" ? block.text : "")
    .filter(Boolean)
    .join(" ");
}

function runtimeMessageActivityMs(entry: SessionMessageEntry): number | undefined {
  if (entry.message.role !== "user" && entry.message.role !== "assistant") return undefined;
  if (typeof entry.message.timestamp === "number") return entry.message.timestamp;
  const timestamp = new Date(entry.timestamp).getTime();
  return Number.isNaN(timestamp) ? undefined : timestamp;
}

/**
 * Return live sessions that should be visible in the session list. Pi delays
 * the first JSONL flush until an assistant message exists, so an accepted new
 * prompt must temporarily be described from its in-memory SessionManager.
 */
export function getRpcSessionInfos(): SessionInfo[] {
  const sessions: SessionInfo[] = [];
  for (const session of getRegistry().values()) {
    if (!session.isAlive()) continue;

    const manager = session.inner.sessionManager;
    const header = manager.getHeader();
    const entries = manager.getEntries() as unknown as Array<
      { type: string; timestamp: string } | SessionMessageEntry
    >;
    const messages = entries.filter((entry): entry is SessionMessageEntry => entry.type === "message");
    const firstUserMessage = messages.find((entry) => entry.message.role === "user");
    const sessionFile = manager.getSessionFile() ?? session.sessionFile;
    const persisted = Boolean(sessionFile && existsSync(sessionFile));

    // An ensure_session call creates an idle, empty runtime while the composer
    // loads commands. Do not leak it into history before a prompt is accepted.
    if (!persisted && (!session.isRunning() || !firstUserMessage)) continue;

    const created = header?.timestamp
      ?? entries[0]?.timestamp
      ?? new Date().toISOString();
    const headerTimestamp = new Date(created).getTime();
    let lastActivityMs = Number.isNaN(headerTimestamp) ? Date.now() : headerTimestamp;
    for (const message of messages) {
      const activityMs = runtimeMessageActivityMs(message);
      if (activityMs !== undefined) lastActivityMs = Math.max(lastActivityMs, activityMs);
    }

    sessions.push({
      path: sessionFile ?? "",
      id: header?.id ?? session.sessionId,
      cwd: header?.cwd ?? session.cwd,
      name: manager.getSessionName(),
      created,
      modified: new Date(lastActivityMs).toISOString(),
      messageCount: messages.length,
      firstMessage: firstUserMessage ? runtimeMessageText(firstUserMessage) || "(no messages)" : "(no messages)",
      transient: !persisted,
    });
  }
  return sessions;
}

export function hasBusyRpcSessionForCwd(cwd: string): boolean {
  const targetCwd = normalizeRpcCwd(cwd);
  if (getStartingSessionCwds().has(targetCwd)) return true;
  return Array.from(getRegistry().values()).some(
    (session) => normalizeRpcCwd(session.cwd) === targetCwd && session.isRunning(),
  );
}

export async function destroyRpcSessionsForCwd(cwd: string): Promise<number> {
  const targetCwd = normalizeRpcCwd(cwd);
  const sessions = Array.from(getRegistry().values()).filter(
    (session) => normalizeRpcCwd(session.cwd) === targetCwd,
  );
  await Promise.all(sessions.map((session) => session.shutdown()));
  return sessions.length;
}

// Include idle wrappers so a run that changes ID and finishes between polls
// is attributed to its final transcript rather than its historical ID.
export function getRpcSessionActivitySnapshot() {
  const runningSessionIds = new Set<string>();
  const sessionIdsByRuntimeId: Record<string, string> = Object.fromEntries(globalThis.__ompFinalSessionIds ?? []);
  for (const session of getRegistry().values()) {
    if (!session.isAlive()) continue;
    sessionIdsByRuntimeId[session.runtimeId] = session.sessionId;
    if (session.isRunning()) runningSessionIds.add(session.sessionId);
  }
  return { runningSessionIds: [...runningSessionIds], sessionIdsByRuntimeId };
}

export function getRunningRpcSessionIds(): string[] {
  const ids = new Set<string>();
  for (const [sessionId, session] of getRegistry()) {
    if (session.isRunning()) ids.add(session.sessionId || sessionId);
  }
  return [...ids];
}

// ----------------------------------------------------------------------------
// Running-status broadcaster
//
// Pushes the current set of running session ids to subscribers whenever any
// session's running state may have changed. This lets the sidebar receive live
// updates over SSE instead of polling. Listeners live on globalThis so they
// survive Next.js hot-reload.
// ----------------------------------------------------------------------------

function getRunningListeners(): Set<(ids: string[]) => void> {
  if (!globalThis.__ompRunningListeners) globalThis.__ompRunningListeners = new Set();
  return globalThis.__ompRunningListeners;
}

/** Subscribe to running-session-id changes. Returns an unsubscribe function. */
export function subscribeRunningSessions(listener: (ids: string[]) => void): () => void {
  const listeners = getRunningListeners();
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

let lastRunningSnapshot = "";

/**
 * Recompute the running-session-id set and, if it changed since the last
 * notification, broadcast it to subscribers.
 */
export function notifyRunningChange(): void {
  const listeners = getRunningListeners();
  if (listeners.size === 0) {
    // A future subscriber receives its own initial snapshot. Clear this one so
    // its first state transition cannot match stale state from an old listener.
    lastRunningSnapshot = "";
    return;
  }
  const ids = getRunningRpcSessionIds();
  const snapshot = JSON.stringify([...ids].sort());
  if (snapshot === lastRunningSnapshot) return;
  lastRunningSnapshot = snapshot;
  for (const listener of listeners) {
    try { listener(ids); } catch { /* ignore listener errors */ }
  }
}

/**
 * Get or create an AgentSession for the given session.
 * For new sessions (sessionFile === ""), omp generates its own id.
 * New sessions resolve enabledModels before construction so the initial model,
 * thinking pin, and SDK scopedModels share one settings snapshot.
 * Pass options.toolNames to pre-configure active tools (empty = all disabled).
 */
export async function startRpcSession(
  sessionId: string,
  sessionFile: string,
  cwd: string | undefined,
  options: RpcSessionStartOptions = {},
): Promise<{ session: AgentSessionWrapper; realSessionId: string }> {
  const { toolNames, initialModel, thinkingLevel } = options;
  const registry = getRegistry();
  const locks = getLocks();

  const existing = getRpcSession(sessionId);
  if (existing?.isAlive()) return { session: existing, realSessionId: existing.sessionId };

  const inflight = locks.get(sessionId);
  if (inflight) return inflight;

  const starting = (async () => {
    // Some extensions access the SDK's global theme even outside the terminal UI.
    initTheme();
    const agentDir = getAgentDir();
    const sessionManager = sessionFile
      ? await SessionManager.open(sessionFile, undefined)
      : (() => {
        if (!cwd) throw new Error("cwd is required for a new session");
        return SessionManager.create(cwd, undefined);
      })();
    const sessionCwd = sessionManager.getCwd();
    const finishStartingSession = trackStartingSession(sessionCwd);

    try {
      const runtime = await getOmpRuntime();
      const settings = await getSettingsForCwd(sessionCwd);

      // Determine which tools to pass based on requested toolNames.
      let toolsOption: string[] | undefined;
      if (toolNames !== undefined) {
        // toolNames === [] -> "all off" (an empty allow-list disables every tool).
        // Otherwise DO NOT pass a builtin-only allow-list: passing CODING_TOOL_NAMES
        // set allowedToolNames to coding builtins only, which filtered every
        // extension/package-provided tool (e.g. subagents, web access) out of the
        // tool registry — so they were unavailable in omp-web sessions even though the
        // `omp` CLI keeps them. Leaving the allow-list unset lets the SDK register all
        // tools (and activate extension tools); we narrow the ACTIVE set below.
        toolsOption = toolNames.length === 0 ? [] : undefined;
      }

      // Gate untrusted project code so opening a repository in a browser tab does
      // not run its `.omp/extensions`, `.omp/tools`, or `.mcp.json` servers (see
      // lib/project-trust.ts). Discovery still runs — only project-local entries
      // are dropped, so user-level extensions keep working.
      const [extensionPaths, customToolPaths] = await Promise.all([
        discoverSessionExtensionPaths({}, sessionCwd, settings),
        discoverCustomToolPaths([], sessionCwd),
      ]);
      const untrusted = untrustedProjectSessionOptions(sessionCwd, agentDir, { extensionPaths, customToolPaths });

      // `SYSTEM.md` / `APPEND_SYSTEM.md`, resolved against this session's cwd the
      // way the CLI resolves them against its own (lib/session-system-prompt.ts).
      const systemPrompts = await resolveSessionSystemPrompts(sessionCwd);

      const { modelRegistry } = runtime;
      const scope = await resolveVisibleModels(modelRegistry, getSetting<string[]>(settings, "enabledModels"), settings);
      const defaultRole = readDefaultModelRole(settings);
      const hasExistingMessages = sessionManager.buildSessionContext().messages.length > 0;
      const initial = hasExistingMessages
        ? { scopedModels: [...scope.scopedModels], model: undefined, thinkingLevel: undefined }
        : selectInitialModelScope(scope, {
          ...(initialModel ? { requestedModel: initialModel } : {}),
          ...(defaultRole ? { defaultModel: defaultRole } : {}),
          ...(thinkingLevel ? { thinkingLevel } : {}),
        });
      const sessionOptions: CreateAgentSessionOptions = {
        cwd: sessionCwd,
        agentDir,
        settings,
        sessionManager,
        modelRegistry,
        hasUI: true,
        ...(initial.model ? { model: initial.model } : {}),
        ...(initial.thinkingLevel ? { thinkingLevel: initial.thinkingLevel } : {}),
        ...(initial.scopedModels.length > 0 ? { scopedModels: initial.scopedModels } : {}),
        ...(toolsOption !== undefined ? { toolNames: toolsOption, restrictToolNames: true } : {}),
        ...(untrusted ?? {}),
      };
      // Remote workspaces: when the cwd is a remote backing dir, make the
      // session operate against the remote. exec mode swaps the core tools for
      // SSH-forwarding implementations; sshfs mode mounts the remote root so
      // the builtin tools see it as a real local path.
      const remoteMarker = readRemoteMarker(sessionCwd);
      if (remoteMarker) {
        if (remoteMarker.mode === "exec") {
          sessionOptions.customTools = createRemoteTools(
            remoteMarker,
            sessionCwd,
            createSshRemoteRunner(remoteMarker.host),
          );
        } else {
          await mountRemoteWorkspace(remoteMarker);
        }
      }
      if (systemPrompts.systemPrompt !== undefined) sessionOptions.customSystemPrompt = systemPrompts.systemPrompt;
      if (systemPrompts.appendPrompt) sessionOptions.appendSystemPrompt = systemPrompts.appendPrompt;
      const { session: inner, eventBus, setToolUIContext } = await createAgentSession(sessionOptions);

      const persistedPreferences = await persistExplicitStartupPreferences(
        runtime.settings,
        {
          ...(initialModel ? { model: initialModel } : {}),
          ...(thinkingLevel ? { thinkingLevel } : {}),
        },
        {
          ...(inner.model
            ? { model: { provider: inner.model.provider, modelId: inner.model.id } }
            : {}),
          thinkingLevel: inner.thinkingLevel ?? "off",
          supportsThinking: Boolean(inner.model?.reasoning),
        },
      );
      if (persistedPreferences.modelDefaultChanged) invalidateModelsCache();

      const session = inner as unknown as AgentSessionLike;

      // If specific tool names were requested (non-empty), set the active tools to the
      // requested builtin coding tools PLUS all extension/package tools, so installed
      // extensions stay usable in omp-web just like in the `omp` CLI.
      if (toolNames && toolNames.length > 0) {
        await session.setActiveToolsByName(withExtensionTools(session, toolNames));
      }

      const wrapper = new AgentSessionWrapper(session, eventBus);
      wrapper.bindToolUiContext(
        setToolUIContext as unknown as (uiContext: ExtensionUiContextLike, hasUI: boolean) => void,
      );
      // When all tools are disabled, clear the system prompt entirely.
      // omp's buildSystemPrompt always produces a non-empty prompt even with no
      // tools; keep this forced after extension discovery and reloads as well.
      if (toolNames?.length === 0) {
        wrapper.setForceEmptySystemPrompt(true);
      }
      wrapper.start();

      const realSessionId = inner.sessionId as string;
      const realSessionFile = inner.sessionFile as string | undefined;
      if (realSessionFile) cacheSessionPath(realSessionId, realSessionFile);

      registry.set(realSessionId, wrapper);
      wrapper.beginExtensionBinding({ forceEmptySystemPrompt: toolNames?.length === 0 });

      return { session: wrapper, realSessionId };
    } finally {
      finishStartingSession();
    }
  })().finally(() => {
    locks.delete(sessionId);
  });

  locks.set(sessionId, starting);
  return starting;
}
