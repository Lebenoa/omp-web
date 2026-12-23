/**
 * Local usage aggregates over the session store: counts by message role and
 * tool, activity timeline, and per-day density for the usage surface.
 * Everything derives from transcript lines only — no context builds — so the
 * math is bounded by file size, not session size. Pure: takes raw lines.
 */

export interface UsageTotals {
  sessions: number;
  userMessages: number;
  assistantMessages: number;
  toolCalls: number;
  toolResults: number;
  /** Distinct tools called (by toolCall name / toolName). */
  distinctTools: number;
  /** First and last activity ISO, null when nothing recorded. */
  firstActivityAt: string | null;
  lastActivityAt: string | null;
}

export interface DayDensity {
  day: string; // YYYY-MM-DD
  messages: number;
}

function dayOf(timestamp: number): string {
  const date = new Date(timestamp);
  const m = `${date.getMonth() + 1}`.padStart(2, "0");
  const d = `${date.getDate()}`.padStart(2, "0");
  return `${date.getFullYear()}-${m}-${d}`;
}

/** Timestamp of an entry: its own `timestamp`, its message's, or sibling fallbacks. */
function entryTimestamp(entry: Record<string, unknown>): number | null {
  const candidates = [
    entry.timestamp,
    (entry as { message?: { timestamp?: unknown } }).message?.timestamp,
    (entry as { message?: { message?: { timestamp?: unknown } } }).message?.message?.timestamp,
  ];
  for (const candidate of candidates) {
    const parsed = typeof candidate === "number" ? candidate : Date.parse(String(candidate ?? ""));
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/** Aggregates one session file's lines into the lifetime totals. */
export function aggregateSessionLines(
  lines: readonly string[],
): { totals: Omit<UsageTotals, "sessions">; days: Map<string, number>; tools: Set<string> } {
  const userMessages: string[] = [];
  let assistantMessages = 0;
  let toolCalls = 0;
  let toolResults = 0;
  const tools = new Set<string>();
  const days = new Map<string, number>();
  let firstAt: number | null = null;
  let lastAt: number | null = null;

  const trackActivity = (timestamp: number | null, message: boolean) => {
    if (timestamp === null) return;
    if (firstAt === null || timestamp < firstAt) firstAt = timestamp;
    if (lastAt === null || timestamp > lastAt) lastAt = timestamp;
    if (message) {
      const day = dayOf(timestamp);
      days.set(day, (days.get(day) ?? 0) + 1);
    }
  };

  for (const line of lines) {
    if (!line.trim()) continue;
    let entry: Record<string, unknown>;
    try {
      entry = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (entry.type !== "message") continue;
    const message = entry.message as {
      role?: string;
      message?: { role?: string };
      content?: unknown;
      toolCallId?: string;
      toolName?: string;
      name?: string;
    } | undefined;
    const role = message?.message?.role ?? message?.role;
    const timestamp = entryTimestamp(entry);

    if (role === "user") {
      userMessages.push(String(entry.id ?? ""));
      trackActivity(timestamp, true);
    } else if (role === "assistant") {
      assistantMessages += 1;
      trackActivity(timestamp, false);
      const content = message?.content;
      if (Array.isArray(content)) {
        for (const block of content) {
          if (block && typeof block === "object" && (block as { type?: string }).type === "toolCall") {
            toolCalls += 1;
            const name = (block as { name?: unknown }).name;
            if (typeof name === "string") tools.add(name);
          }
        }
      }
    } else if (role === "toolResult") {
      toolResults += 1;
      trackActivity(timestamp, false);
      const toolName = typeof message?.toolName === "string" ? message.toolName : undefined;
      if (toolName) tools.add(toolName);
    }
  }

  return {
    totals: {
      userMessages: userMessages.length,
      assistantMessages,
      toolCalls,
      toolResults,
      distinctTools: tools.size,
      firstActivityAt: firstAt === null ? null : new Date(firstAt).toISOString(),
      lastActivityAt: lastAt === null ? null : new Date(lastAt).toISOString(),
    },
    days,
    tools,
  };
}

/** Merges per-session aggregates into the store-wide totals. */
export function mergeTotals(
  ...parts: Array<{ totals: Omit<UsageTotals, "sessions">; days: Map<string, number>; tools: Set<string> }>
): { totals: Omit<UsageTotals, "sessions">; days: Map<string, number> } {
  const days = new Map<string, number>();
  const tools = new Set<string>();
  const totals = {
    userMessages: 0,
    assistantMessages: 0,
    toolCalls: 0,
    toolResults: 0,
    distinctTools: 0,
    firstActivityAt: null as string | null,
    lastActivityAt: null as string | null,
  };
  for (const part of parts) {
    totals.userMessages += part.totals.userMessages;
    totals.assistantMessages += part.totals.assistantMessages;
    totals.toolCalls += part.totals.toolCalls;
    totals.toolResults += part.totals.toolResults;
    for (const [day, count] of part.days) days.set(day, (days.get(day) ?? 0) + count);
    for (const tool of part.tools) tools.add(tool);
    if (part.totals.firstActivityAt !== null
      && (totals.firstActivityAt === null || part.totals.firstActivityAt < totals.firstActivityAt)) {
      totals.firstActivityAt = part.totals.firstActivityAt;
    }
    if (part.totals.lastActivityAt !== null
      && (totals.lastActivityAt === null || part.totals.lastActivityAt > totals.lastActivityAt)) {
      totals.lastActivityAt = part.totals.lastActivityAt;
    }
  }
  totals.distinctTools = tools.size;
  return { totals, days };
}

/** The last `days` days of density, zero-filled, oldest first. */
export function densitySeries(days: Map<string, number>, windowDays: number, now = Date.now()): DayDensity[] {
  const out: DayDensity[] = [];
  for (let offset = windowDays - 1; offset >= 0; offset -= 1) {
    const day = dayOf(now - offset * 24 * 60 * 60 * 1000);
    out.push({ day, messages: days.get(day) ?? 0 });
  }
  return out;
}