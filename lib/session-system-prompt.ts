import { findConfigFile } from "@oh-my-pi/pi-coding-agent/config";
import { discoverSystemPromptOverride, resolvePromptInput } from "@oh-my-pi/pi-coding-agent/system-prompt";

/**
 * `SYSTEM.md` / `APPEND_SYSTEM.md` resolution for omp-web sessions.
 *
 * The `omp` CLI resolves both files before it creates a session — project-local
 * first, then user-level — and hands the text to `createAgentSession` as
 * `customSystemPrompt` / `appendSystemPrompt`. omp-web builds its own session
 * options in `lib/rpc-manager.ts`, so a browser session used to silently drop
 * every prompt file the same user gets in the terminal (issue #28).
 *
 * The lookups are omp's own — `discoverSystemPromptOverride` for `SYSTEM.md`
 * and `findConfigFile` for `APPEND_SYSTEM.md`, never hand-rolled — so the
 * config roots and their precedence cannot drift from the CLI's. Two things
 * differ, both forced by serving many projects from one process:
 *
 * - The CLI resolves against `getProjectDir()`, i.e. the directory `omp` was
 *   started in. Here every lookup is bound to the session's own cwd.
 * - Project-local prompt files come from whatever repository the browser
 *   opened, so `lib/project-trust.ts` is in scope. They load for untrusted
 *   projects too, deliberately: they are data folded into the system prompt —
 *   the same category as skills, rules and `AGENTS.md`, which the trust gate
 *   leaves alone — and the gate exists for code omp *imports and executes*.
 *   They are a prompt-injection surface exactly as they are in the CLI; see
 *   `docs/project-trust.md`.
 */

export interface ResolvedSessionSystemPrompts {
  /** `SYSTEM.md` text, rendered through omp's custom system prompt template. */
  systemPrompt: string | undefined;
  /** `APPEND_SYSTEM.md` text, appended to the rendered system prompt. */
  appendPrompt: string | undefined;
}

/**
 * First match for `fileName`, project-level before user-level.
 *
 * `findConfigFile` orders user directories ahead of project ones, so the CLI
 * asks twice to invert that; mirror it rather than reordering the result.
 */
function discoverPromptFile(fileName: string, cwd: string): string | undefined {
  return findConfigFile(fileName, { user: false, cwd }) ?? findConfigFile(fileName, { user: true, cwd });
}

/**
 * Resolve the prompt files a session started in `cwd` should carry.
 *
 * Both fields are `undefined` when no file exists, which keeps the session on
 * omp's default prompt.
 */
export async function resolveSessionSystemPrompts(cwd: string): Promise<ResolvedSessionSystemPrompts> {
  // omp 19 resolves SYSTEM.md through the capability discovery the CLI uses
  // (`discoverSystemPromptOverride`): `.omp` nearest project config dir,
  // `.agent`/`.agents` walk-up and user home. The old `.claude`/`.codex`/
  // `.gemini` roots no longer participate. Kind "template" (a
  // `SYSTEM_TEMPLATE.md`) has no omp-web counterpart, so only literal text is
  // carried — the same contract as before, minus the retired roots.
  const [override, appendPrompt] = await Promise.all([
    discoverSystemPromptOverride(cwd),
    resolvePromptInput(discoverPromptFile("APPEND_SYSTEM.md", cwd), "append system prompt"),
  ]);
  return {
    systemPrompt: override?.kind === "text" ? override.content : undefined,
    appendPrompt,
  };
}
