import { readFileSync } from "fs";
import { join } from "path";
import { getAgentDir } from "@oh-my-pi/pi-coding-agent";

/**
 * Global notices: an operator-published notice file in the agent dir
 * (omp-web-notices.json). The file is hand-maintained — the route only reads
 * and filters it. One entry:
 *
 *   { "id": "restart-2026-01-02", "severity": "warning",
 *     "title": "Maintenance", "message": "Server restarts at 02:00 UTC.",
 *     "since": "2025-12-30T00:00:00Z", "until": "2026-01-03T00:00:00Z" }
 */

export type NoticeSeverity = "info" | "success" | "warning" | "error";

export interface GlobalNotice {
  id: string;
  severity: NoticeSeverity;
  title: string;
  message: string;
  /** ISO; absent = always. */
  since?: string;
  /** ISO; absent = no end. */
  until?: string;
}

export function noticesFilePath(): string {
  return join(getAgentDir(), "omp-web-notices.json");
}

/** Active notices at the current moment, stable order (file order). */
export function activeNotices(now = Date.now()): GlobalNotice[] {
  try {
    const parsed = JSON.parse(readFileSync(noticesFilePath(), "utf8")) as unknown;
    if (!Array.isArray(parsed)) return [];
    const nowMs = now;
    return parsed.filter((notice): notice is GlobalNotice => {
      if (!notice || typeof notice !== "object") return false;
      const record = notice as Record<string, unknown>;
      if (typeof record.id !== "string" || !record.id) return false;
      if (typeof record.title !== "string" || typeof record.message !== "string") return false;
      if (!["info", "success", "warning", "error"].includes(record.severity as string)) return false;
      if (typeof record.since === "string" && Date.parse(record.since) > nowMs) return false;
      if (typeof record.until === "string" && Date.parse(record.until) < nowMs) return false;
      return true;
    });
  } catch {
    return [];
  }
}