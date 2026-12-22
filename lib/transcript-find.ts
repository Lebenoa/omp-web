import type { AgentMessage } from "./types";

/**
 * In-transcript find: a case-insensitive substring search over the *whole*
 * in-memory transcript (all roles, thinking, tool calls and results), not the
 * cross-session user-message index in `lib/session-search.ts`.
 *
 * The transcript is plain state, so no disk index is needed — the scan runs
 * per keystroke over `messages`/`entryIds`, which are already in memory and at
 * most a few thousand entries. One message is one hit even when the query
 * appears several times inside it; the UI jumps message to message, so a
 * per-occurrence index would only add noise.
 */

export interface TranscriptFindHit {
  entryId: string;
  /** Index into the transcript's parallel `messages`/`entryIds` arrays. */
  idx: number;
  /** Preview text (truncated); the match test runs on the full text. */
  text: string;
}

const MAX_TEXT_CHARS = 4_000;

function pushBlockTexts(content: unknown, out: string[]): void {
  if (typeof content === "string") {
    const text = content.trim();
    if (text) out.push(text);
    return;
  }
  if (!Array.isArray(content)) return;
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const b = block as Record<string, unknown>;
    switch (b.type) {
      case "text":
        if (typeof b.text === "string") out.push(b.text);
        break;
      case "thinking":
        if (typeof b.thinking === "string") out.push(b.thinking);
        break;
      case "toolCall":
      case "tool_call": {
        const name = b.toolName ?? b.name;
        if (typeof name === "string") out.push(name);
        const input = b.input ?? b.arguments;
        if (typeof input === "string") out.push(input);
        else if (input != null) {
          try {
            out.push(JSON.stringify(input));
          } catch {
            // Unserializable input (circular) — skip, the name already matches.
          }
        }
        break;
      }
      case "toolResult": {
        pushBlockTexts(b.content, out);
        if (typeof b.output === "string") out.push(b.output);
        break;
      }
      case "image":
        if (typeof b.alt === "string") out.push(b.alt);
        break;
      default:
        break;
    }
  }
}

function fullMessageText(message: AgentMessage): string {
  const out: string[] = [];
  if ("content" in message) pushBlockTexts(message.content, out);
  return out.join("\n").trim();
}

/** Searchable plain text of one message, truncated to a preview-friendly size. */
export function messageFindText(message: AgentMessage): string {
  return fullMessageText(message).slice(0, MAX_TEXT_CHARS);
}

/** Case-insensitive substring find; transcript order preserved. */
export function findInTranscript(
  messages: AgentMessage[],
  entryIds: string[],
  query: string,
): TranscriptFindHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits: TranscriptFindHit[] = [];
  const limit = Math.min(messages.length, entryIds.length);
  for (let idx = 0; idx < limit; idx += 1) {
    const full = fullMessageText(messages[idx]);
    if (!full.toLowerCase().includes(q)) continue;
    hits.push({ entryId: entryIds[idx], idx, text: full.slice(0, MAX_TEXT_CHARS) });
  }
  return hits;
}