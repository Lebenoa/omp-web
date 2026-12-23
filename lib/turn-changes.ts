/**
 * Per-turn changed-file extraction from a session transcript, plus the rewind
 * decision logic. Pure (no fs) so the turn model is unit-tested; the actual
 * byte restore lives in the runtime (baseline ring + git).
 */

export interface TurnChange {
  /** Absolute path the call changed. */
  path: string;
  tool: string;
}

export interface TurnSummary {
  /** Entry id of the user message that opened the turn. */
  turnEntryId: string;
  /** The turn's changed files, in first-change order, deduplicated. */
  files: TurnChange[];
}

/** Path keys in a tool-call's args, by tool. */
function pathFromArgs(toolName: string, args: Record<string, unknown>): string | null {
  if (typeof args.filePath === "string") return args.filePath;
  if (typeof args.path === "string") return args.path;
  return null;
}

function changePathsFromResult(details: unknown): string[] {
  if (!details || typeof details !== "object") return [];
  const changes = (details as { changes?: unknown }).changes;
  if (!Array.isArray(changes)) return [];
  const paths: string[] = [];
  for (const change of changes) {
    if (!change || typeof change !== "object") continue;
    const args = (change as { args?: unknown }).args;
    if (args && typeof args === "object") {
      const p = pathFromArgs((change as { tool?: string }).tool ?? "", args as Record<string, unknown>);
      if (p) paths.push(p);
    }
  }
  return paths;
}

interface TranscriptEntry {
  type?: string;
  id?: string;
  parentId?: string | null;
  message?: {
    role?: string;
    message?: { role?: string };
    content?: unknown;
    toolCallId?: string;
  };
}

type EntryMessage = NonNullable<TranscriptEntry["message"]>;

/**
 * Groups changed files per turn. A turn starts at a user message; within it,
 * tool calls (edit/write/bash/eval) report the paths they changed — from the
 * call's own args first, and from result details.changes (the SDK's cards).
 */
export function groupTurnChanges(entries: readonly TranscriptEntry[]): TurnSummary[] {
  const turns: TurnSummary[] = [];
  let current: TurnSummary | null = null;
  const seen = new Set<string>();

  const flush = () => {
    if (current) {
      current.files = current.files.filter((change, index, all) =>
        all.findIndex((other) => other.path === change.path) === index);
      turns.push(current);
      current = null;
    }
    seen.clear();
  };

  for (const entry of entries) {
    const message = (entry.message?.message ?? entry.message) as EntryMessage | undefined;
    if (message?.role === "user") {
      flush();
      current = { turnEntryId: entry.id ?? "", files: [] };
      continue;
    }
    if (!current) continue;
    if (entry.type === "message" && message?.role === "toolResult") {
      const details = extractDetails(message.content);
      for (const path of changePathsFromResult(details)) {
        if (!seen.has(path)) {
          seen.add(path);
          current.files.push({ path, tool: "bash" });
        }
      }
    }
    if (entry.type === "message" && message?.role === "assistant") {
      for (const block of asArray(message.content)) {
        if (block?.type !== "toolCall") continue;
        const toolName = typeof block.name === "string" ? block.name : "";
        const args = block.arguments ?? block.input;
        if (typeof args === "object" && args) {
          const path = pathFromArgs(toolName, args as Record<string, unknown>);
          if (!toolName) continue;
          const changed = toolName === "edit" || toolName === "write";
          if (changed && path && !seen.has(path)) {
            seen.add(path);
            current.files.push({ path, tool: toolName as "edit" | "write" });
          }
        }
      }
    }
  }
  flush();
  return turns;
}

function extractDetails(content: unknown): unknown {
  for (const block of asArray(content)) {
    if (block && typeof block === "object" && "details" in block) {
      return (block as { details?: unknown }).details;
    }
    if (block && typeof block === "object" && "content" in block) {
      const inner = extractDetails((block as { content?: unknown }).content);
      if (inner !== undefined) return inner;
    }
  }
  return undefined;
}

function asArray(value: unknown): Array<Record<string, unknown> | null> {
  return Array.isArray(value) ? value : [];
}