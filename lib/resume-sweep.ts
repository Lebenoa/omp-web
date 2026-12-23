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

function messageText(message: TailMessage): string {
  const content = message.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .filter((b): b is { type: "text"; text: string } =>
        typeof b === "object" && b !== null && (b as { type?: unknown }).type === "text"
        && typeof (b as { text?: unknown }).text === "string")
      .map((b) => b.text)
      .join("\n");
  }
  return "";
}

/** An assistant turn that produced a real answer — the conversation is complete. */
function isAssistantAnswer(message: TailMessage): boolean {
  if (message.role !== "assistant") return false;
  return messageText(message).trim() !== "";
}

/** The killed-wrapper marker omp flushes: an aborted or errored tool result. */
function isAbortedResult(message: TailMessage): boolean {
  if (message.role !== "toolResult") return false;
  if ((message as { isError?: unknown }).isError === true) return true;
  return /^\[aborted\]/i.test(messageText(message).trimStart());
}

/**
 * Whether a session file tail is an interrupted run. The reliable evidence is
 * the tail's *shape*, not the absence of text anywhere after the last prompt:
 * a multi-turn run streams many text replies after the user's prompt, so
 * "no assistant text" is a false negative for anything but single-prompt
 * sessions. omp marks a cut turn itself — the `[aborted]` tool result and the
 * empty trailing assistant a killed wrapper flushes — so the classifier looks
 * for those signatures:
 *
 *   - last entry is an aborted/error tool result;
 *   - last entry is a cut-off assistant (no text) whose predecessor is an
 *     aborted tool result or a user/continue prompt;
 *   - last entry is a bare user prompt or continue directive.
 *
 * A completed answer as the last entry (or a plain tool-result tail without
 * abort markers) means the turn finished; a killed mid-batch run that never
 * flushed its abort marker is not detectable from the file and is skipped.
 */
export function isInterruptedTail(lines: string[]): boolean {
  const entries = parseTailEntries(lines);
  if (entries.length === 0) return false;

  const last = entries[entries.length - 1];
  if (isAssistantAnswer(last)) return false;
  if (last.role === "toolResult") return isAbortedResult(last);

  // Bare prompt / continue directive, or a cut-off assistant at the end.
  if (last.role === "user") return last.synthetic !== true && last.attribution !== "agent";
  if (last.role === "developer" && last.userInitiated === true) return true;
  if (last.role === "assistant") {
    const previous = entries[entries.length - 2];
    if (!previous) return true; // nothing but a cut-off assistant
    if (previous.role === "toolResult" && isAbortedResult(previous)) return true;
    if (previous.role === "user" && previous.synthetic !== true && previous.attribution !== "agent") return true;
    if (previous.role === "developer" && previous.userInitiated === true) return true;
  }
  return false;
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