import { Database } from "bun:sqlite";
import { join } from "path";

const grantsSchema = "grants (key TEXT PRIMARY KEY, tool TEXT NOT NULL, approved_at TEXT NOT NULL)";

export interface ApprovalGrant {
  key: string;
  tool: string;
  approvedAt: string;
}

export function approvalCachePath(agentDir: string): string {
  return join(agentDir, "approval-cache.db");
}

/** Reads every remembered grant (tool and path) from the SDK's approval cache. */
export function listApprovalGrants(agentDir: string): ApprovalGrant[] {
  const filePath = approvalCachePath(agentDir);
  let db: Database | null = null;
  try {
    db = new Database(filePath, { readonly: true });
    // Column order defence: the store is `grants(key, tool, approved_at)`; a
    // v1 file without the table yields zero grants rather than an exception.
    const table = db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='grants'").get() as { name?: string } | null;
    if (!table?.name) return [];
    db.run("PRAGMA busy_timeout = 5000");
    const rows = db.query("SELECT key, tool, approved_at FROM grants ORDER BY approved_at DESC").all() as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      key: String(row.key ?? ""),
      tool: String(row.tool ?? ""),
      approvedAt: String(row.approved_at ?? ""),
    })).filter((g) => g.key);
  } catch {
    // No cache yet (or unreadable) — nothing to show.
    return [];
  } finally {
    db?.close();
  }
}

/** Deletes one remembered grant by key; returns false when the key was absent. */
export function revokeApprovalGrant(agentDir: string, key: string): boolean {
  const filePath = approvalCachePath(agentDir);
  const db = new Database(filePath);
  try {
    db.run("PRAGMA busy_timeout = 5000");
    const result = db.run("DELETE FROM grants WHERE key = ?", [key]);
    return Number(result.changes) > 0;
  } finally {
    db.close();
  }
}

/** Reliable path clear: DELETE FROM grants with the caller's own write db. */
export function clearAllApprovalGrants(agentDir: string): void {
  const filePath = approvalCachePath(agentDir);
  const db = new Database(filePath);
  try {
    db.run("PRAGMA busy_timeout = 5000");
    db.run("CREATE TABLE IF NOT EXISTS grants (key TEXT PRIMARY KEY, tool TEXT NOT NULL, approved_at TEXT NOT NULL)");
    db.run("DELETE FROM grants");
  } finally {
    db.close();
  }
}

/** Pretty label for a grant key: `tier:subject` split on the first colon. */
export function describeApprovalKey(key: string): { tier: string; subject: string } {
  const idx = key.indexOf(":");
  if (idx <= 0) return { tier: key, subject: key };
  return { tier: key.slice(0, idx), subject: key.slice(idx + 1) };
}

// Re-exported here so the route and any test share one spelling of the column
// contract should the SDK change it.
export const APPROVAL_SCHEMA = grantsSchema;