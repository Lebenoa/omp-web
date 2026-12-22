import type { AgentMessage } from "./types";

/**
 * Model trajectory: which model actually answered which part of a transcript.
 *
 * Assistant messages carry `provider`/`model` (the runtime model that produced
 * them), so the trajectory is derived by grouping consecutive assistant
 * messages by `provider:model` — no extra API, and it stays correct for the
 * branch the client has loaded. A `model_change` in the file shows up here as
 * a switch between segments, which matches what the user saw.
 */

export interface ModelSegment {
  /** `${provider}:${model}` when known, else `unknown:N` for unique keys. */
  key: string;
  provider: string | null;
  model: string | null;
  /** First and last assistant-message indices in the segment. */
  fromIdx: number;
  toIdx: number;
  /** Assistant messages in the segment (each counts as one). */
  messageCount: number;
  /** User prompts the segment answered — user messages between its bounds. */
  userTurnCount: number;
  /** Timestamps of the first/last assistant message, when present. */
  startTime: number | null;
  endTime: number | null;
}

export interface ModelTrajectory {
  segments: ModelSegment[];
  /** Number of model switches between successive segments. */
  switchCount: number;
}

function messageModel(message: AgentMessage): { provider: string | null; model: string | null } {
  const m = message as AgentMessage & { provider?: unknown; model?: unknown };
  const provider = typeof m.provider === "string" && m.provider ? m.provider : null;
  const model = typeof m.model === "string" && m.model ? m.model : null;
  return { provider, model };
}

/** Group consecutive assistant messages by the model that produced them. */
export function deriveModelTrajectory(messages: AgentMessage[]): ModelTrajectory {
  const segments: ModelSegment[] = [];
  let unknownCount = 0;

  for (let idx = 0; idx < messages.length; idx += 1) {
    const message = messages[idx];
    if (message.role !== "assistant") continue;

    const { provider, model } = messageModel(message);
    const key = model ? `${provider ?? "unknown"}:${model}` : `unknown:${unknownCount += 1}`;
    const timestamp = (message as AgentMessage & { timestamp?: unknown }).timestamp;
    const time = typeof timestamp === "number" ? timestamp : null;

    const current = segments[segments.length - 1];
    if (current && current.key === key) {
      current.toIdx = idx;
      current.messageCount += 1;
      if (time != null) current.endTime = time;
      continue;
    }

    // An assistant message without a model carries on the current segment
    // rather than opening a synthetic one (early streamed messages).
    if (current && !model) {
      current.toIdx = idx;
      current.messageCount += 1;
      if (time != null) current.endTime = time;
      continue;
    }

    segments.push({
      key,
      provider,
      model,
      fromIdx: idx,
      toIdx: idx,
      messageCount: 1,
      userTurnCount: 0,
      startTime: time,
      endTime: time,
    });
  }

  // User prompts each segment answered: every user message since the previous
  // segment ended (or the transcript start), up to this segment's last message.
  let switchCount = 0;
  let prevEnd = -1;
  for (let s = 0; s < segments.length; s += 1) {
    const segment = segments[s];
    let turns = 0;
    for (let idx = prevEnd + 1; idx <= segment.toIdx; idx += 1) {
      if (messages[idx]?.role === "user") turns += 1;
    }
    segment.userTurnCount = turns;
    prevEnd = segment.toIdx;
    if (s > 0) switchCount += 1;
  }

  return { segments, switchCount };
}

/** Resolve a segment to its display name through the app's model-name map. */
export function resolveModelName(
  segment: Pick<ModelSegment, "provider" | "model">,
  modelNames: Record<string, string> | undefined,
): string {
  if (!segment.model) return "Unknown model";
  const qualified = segment.provider ? `${segment.provider}:${segment.model}` : segment.model;
  return modelNames?.[qualified] ?? modelNames?.[segment.model] ?? qualified;
}