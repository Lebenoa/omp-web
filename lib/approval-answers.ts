import type { ExtensionApprovalAnswerLike } from "./omp-types";

/**
 * Parses a browser approval-dialog answer into the SDK's answer shape.
 * Anything unrecognized is a deny (fail closed).
 */
export function parseApprovalAnswer(raw: string): ExtensionApprovalAnswerLike {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed === "object" && parsed !== null && "grant" in parsed) {
      return parsed as { grant: string; always: boolean };
    }
  } catch {
    // plain answer string
  }
  if (raw === "once" || raw === "session") return raw;
  return "deny";
}