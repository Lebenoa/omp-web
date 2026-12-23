import { readFile } from "node:fs/promises";
import { listAllSessions } from "./session-reader";
import { getRpcSession, startRpcSession } from "./rpc-manager";

/**
 * Auto-resume sweep for sessions a server restart cut mid-run, dsh-style:
 * when the UI comes back, interrupted runs pick up where they died instead of
 * waiting for the operator to type `.` per session.
 *
 * Scope is deliberately narrow: only sessions whose last activity is recent
 * (the deploy/restart happens during active work) and whose file tail shows
 * an unanswered prompt. Once resumed, the tail gains the follow-up output and
 * stops matching, so the sweep is naturally idempotent.
 */
export const AUTO_RESUME_WINDOW_MS = 60 * 60 * 1000;
const TAIL_LINES = 120;

export interface ResumeSweepResult {
  resumed: Array<{ sessionId: string; path: string }>;
  skipped: string[];
  errors: Array<{ sessionId: string; error: string }>;
}

interface TailMessage {
  role: string;
  synthetic?: boolean;
  attribution?: unknown;
  userInitiated?: boolean;
  content?: unknown;
}

function parseTailEntries(lines: string[]): TailMessage[] {
  const entries: TailMessage[] = [];
  for (const line of lines.slice(-TAIL_LINES)) {
    if (!line.trim()) continue;
    try {
      const entry = JSON.parse(line) as { type?: unknown; message?: unknown };
      if (entry?.type !== "message") continue;
      entries.push(entry.message as TailMessage);
    } catch {
      // Partial line from a concurrent write: ignore.
    }
  }
  return entries;
}

/**
 * Whether a session file tail is an interrupted run: the last user-authored
 * prompt (or manual-continue directive) has no completed text answer after it.
 * Mirrors omp's own unansweredPrompt classification — toolCall batches,
 * results and empty/thinking-only assistants after the prompt all mean the
 * turn never finished.
 */
export function isInterruptedTail(lines: string[]): boolean {
  const entries = parseTailEntries(lines);

  let promptIdx = -1;
  for (let i = entries.length - 1; i >= 0; i--) {
    const m = entries[i];
    if (m.role === "user" && m.synthetic !== true && m.attribution !== "agent") {
      promptIdx = i;
      break;
    }
    if (m.role === "developer" && m.userInitiated === true) {
      promptIdx = i;
      break;
    }
  }
  if (promptIdx === -1) return false;

  for (let i = promptIdx + 1; i < entries.length; i++) {
    const m = entries[i];
    if (m.role !== "assistant") continue;
    const content = m.content;
    const hasAnswer = typeof content === "string"
      ? content.trim() !== ""
      : Array.isArray(content) && content.some(
        (b): b is { type: "text"; text: string } =>
          typeof b === "object" && b !== null
          && (b as { type?: unknown }).type === "text"
          && typeof (b as { text?: unknown }).text === "string"
          && (b as { text: string }).text.trim() !== "",
      );
    if (hasAnswer) return false;
  }
  return true;
}

// Dedupe per (session, mtime): a sweep that error-exits must not hot-loop on
// every reload while the tail is unchanged.
const attempted = new Set<string>();
export function resetAttemptedForTests(): void {
  attempted.clear();
}

export async function sweepInterruptedSessions(now = Date.now()): Promise<ResumeSweepResult> {
  const result: ResumeSweepResult = { resumed: [], skipped: [], errors: [] };
  const sessions = await listAllSessions();
  const candidates = sessions
    .filter((s) => now - new Date(s.modified).getTime() <= AUTO_RESUME_WINDOW_MS)
    .sort((a, b) => b.modified.localeCompare(a.modified));

  for (const session of candidates) {
    const key = `${session.id}:${session.modified}`;
    if (attempted.has(key)) {
      result.skipped.push(session.id);
      continue;
    }
    let tail: string[];
    try {
      tail = (await readFile(session.path, "utf8")).split("\n");
    } catch {
      // Deleted/moved concurrently, or unreadable: not ours to resume.
      attempted.add(key);
      result.skipped.push(session.id);
      continue;
    }
    if (!isInterruptedTail(tail)) continue;
    attempted.add(key);

    try {
      let wrapper = getRpcSession(session.id);
      if (!wrapper || !wrapper.isAlive()) {
        ({ session: wrapper } = await startRpcSession(session.id, session.path, undefined));
      }
      await wrapper.resumeInterrupted();
      result.resumed.push({ sessionId: session.id, path: session.path });
    } catch (error) {
      result.errors.push({ sessionId: session.id, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return result;
}