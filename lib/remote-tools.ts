import { z } from "@oh-my-pi/omptype/zod";
import type { CustomTool } from "@oh-my-pi/pi-coding-agent";
import { pathForSh, shDoubleQuote } from "./remotes";
import { mapToRemotePath, type RemoteWorkspaceMeta } from "./remote-session";

/**
 * Per-session tool overrides for "exec" remote workspaces. Same-named
 * `customTools` entries take precedence over the SDK's builtin tools
 * (registered after, Map last-wins), so the model sees one `bash`/`read`/…
 * whose implementation forwards over SSH — the agent's cwd stays the local
 * marker dir.
 *
 * Transport:
 * - `safe` — the script is single-quote-free (read/write/edit/glob/grep): one
 *   `ssh host` call wrapped in `sh -c '…'`, safe under any login shell.
 * - `file` — arbitrary content (bash): the script is piped to a remote temp
 *   file via safe `cat >`, then run with `sh <file>`; no quoting constraints.
 */

export interface RemoteRunRequest {
  kind: "safe" | "file";
  script: string;
  /** stdin payload (write tool). */
  input?: string;
  /** Allocate a remote pty (bash tool); output arrives with \r\n. */
  pty?: boolean;
  onUpdate?: (text: string) => void;
}

export interface RemoteRunResult {
  stdout: string;
  exit: number;
}

/** Abstraction over the ssh transport so tool builders stay pure/testable. */
export type RemoteRunner = (request: RemoteRunRequest) => Promise<RemoteRunResult>;

const TEXT_BLOCK = { type: "text" as const, text: "" };

const readParameters = z.object({
  path: z.string().describe("Absolute path, or a path relative to the workspace root"),
  offset: z.number().int().min(0).optional().describe("Start reading from byte offset"),
  limit: z.number().int().min(1).optional().describe("Maximum bytes to read"),
});

const writeParameters = z.object({
  path: z.string().describe("Absolute path, or a path relative to the workspace root"),
  content: z.string().describe("The full file content"),
});

const editParameters = z.object({
  file_path: z.string().describe("Absolute path, or a path relative to the workspace root"),
  old_string: z.string().describe("The exact text to replace"),
  new_string: z.string().describe("The replacement text"),
  replace_all: z.boolean().optional().describe("Replace every occurrence; requires old_string to appear at least once"),
});

const bashParameters = z.object({
  command: z.string().describe("The command to run (bash syntax)"),
  timeout: z.number().int().min(1).max(600).optional().describe("Timeout in seconds (default 120)"),
});

const globParameters = z.object({
  pattern: z.string().describe("A glob pattern, e.g. '*.ts' or '**/*.md'"),
  path: z.string().optional().describe("Base directory (workspace root by default)"),
});

const grepParameters = z.object({
  pattern: z.string().describe("The regex to search for"),
  path: z.string().optional().describe("Base directory (workspace root by default)"),
});

export function createRemoteTools(
  meta: RemoteWorkspaceMeta,
  markerDir: string,
  runner: RemoteRunner,
): CustomTool[] {
  const remotePath = (localPath: unknown): string => {
    if (typeof localPath !== "string" || localPath.length === 0) throw new Error("path is required");
    return mapToRemotePath(markerDir, meta, localPath);
  };

  const workspaceBase = (path: string | undefined): string => {
    return typeof path === "string" && path.length > 0 ? remotePath(path) : meta.root;
  };

  const read: CustomTool<typeof readParameters> = {
    name: "read",
    label: "Read file",
    description: "Read a file from the remote workspace. Returns text up to 1 MB.",
    parameters: readParameters,
    strict: true,
    async execute(_toolCallId, params, onUpdate) {
      const script = `dd if=${pathForSh(remotePath(params.path))} bs=1 skip=${params.offset ?? 0} count=${params.limit ?? 1048576} 2>/dev/null`;
      const { stdout, exit } = await runner({
        kind: "safe",
        script,
        onUpdate: onUpdate ? (text) => onUpdate({ content: [{ ...TEXT_BLOCK, text }] }) : undefined,
      });
      return { content: [{ ...TEXT_BLOCK, text: stdout }], isError: exit !== 0 && stdout.length === 0 };
    },
  };

  const write: CustomTool<typeof writeParameters> = {
    name: "write",
    label: "Write file",
    description: "Write the full content to a file in the remote workspace (creates or overwrites).",
    parameters: writeParameters,
    strict: true,
    async execute(_toolCallId, params) {
      const script = `cat > ${pathForSh(remotePath(params.path))}`;
      const { exit } = await runner({ kind: "safe", script, input: params.content });
      return {
        content: [{ ...TEXT_BLOCK, text: exit === 0 ? "File written." : `Write failed (exit ${exit}).` }],
        isError: exit !== 0,
      };
    },
  };

  const edit: CustomTool<typeof editParameters> = {
    name: "edit",
    label: "Edit file",
    description: "Replace old_string with new_string in a remote workspace file (read-modify-write; prefers replace_all over uniqueness).",
    parameters: editParameters,
    strict: true,
    async execute(_toolCallId, params) {
      const path = remotePath(params.file_path);
      const { stdout, exit } = await runner({ kind: "safe", script: `cat ${pathForSh(path)} 2>/dev/null` });
      if (exit !== 0) {
        return { content: [{ ...TEXT_BLOCK, text: `File not found: ${params.file_path}` }], isError: true };
      }
      const occurrences = stdout.split(params.old_string).length - 1;
      if (occurrences === 0) {
        return { content: [{ ...TEXT_BLOCK, text: "old_string not found in file." }], isError: true };
      }
      const next = params.replace_all
        ? stdout.split(params.old_string).join(params.new_string)
        : stdout.replace(params.old_string, params.new_string);
      const { exit: writeExit } = await runner({ kind: "safe", script: `cat > ${pathForSh(path)}`, input: next });
      return {
        content: [{ ...TEXT_BLOCK, text: `${occurrences} occurrence(s), ${params.replace_all ? "all" : "first"} replaced.` }],
        isError: writeExit !== 0,
      };
    },
  };

  const bash: CustomTool<typeof bashParameters> = {
    name: "bash",
    label: "Run command",
    description: "Run a shell command on the remote workspace host from its workspace directory, with a pty attached.",
    parameters: bashParameters,
    strict: true,
    async execute(_toolCallId, params, onUpdate) {
      const script = `cd ${pathForSh(meta.root)} && ${params.command}`;
      const { stdout, exit } = await runner({
        kind: "file",
        script,
        pty: true,
        onUpdate: onUpdate ? (text) => onUpdate({ content: [{ ...TEXT_BLOCK, text }] }) : undefined,
      });
      return {
        content: [
          { ...TEXT_BLOCK, text: stdout.length > 0 ? stdout : `(no output, exit ${exit})` },
        ],
        isError: exit !== 0,
      };
    },
  };

  const glob: CustomTool<typeof globParameters> = {
    name: "glob",
    label: "List files",
    description: "Find files in the remote workspace whose basename matches a glob pattern.",
    parameters: globParameters,
    strict: true,
    async execute(_toolCallId, params) {
      const script = `find ${pathForSh(workspaceBase(params.path))} -type f -name ${shDoubleQuote(params.pattern.replace(/^\*\*\//, ""))} 2>/dev/null | head -500`;
      const { stdout, exit } = await runner({ kind: "safe", script });
      if (exit !== 0 && stdout.length === 0) return { content: [{ ...TEXT_BLOCK, text: "" }], useless: true };
      return { content: [{ ...TEXT_BLOCK, text: stdout }] };
    },
  };

  const grep: CustomTool<typeof grepParameters> = {
    name: "grep",
    label: "Search code",
    description: "Search a directory on the remote workspace for a pattern (POSIX extended regex), returning path:line matches.",
    parameters: grepParameters,
    strict: true,
    async execute(_toolCallId, params) {
      const script = `grep -rnE -- ${shDoubleQuote(params.pattern)} ${pathForSh(workspaceBase(params.path))} 2>/dev/null | head -500`;
      const { stdout, exit } = await runner({ kind: "safe", script });
      if (exit !== 0 && stdout.length === 0) return { content: [{ ...TEXT_BLOCK, text: "" }], useless: true };
      return { content: [{ ...TEXT_BLOCK, text: stdout }] };
    },
  };

  return [read, write, edit, bash, glob, grep];
}