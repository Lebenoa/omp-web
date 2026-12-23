import { randomBytes } from "crypto";
import { existsSync, mkdirSync, readFileSync, unlinkSync } from "fs";
import { join } from "path";
import { writePrivateFileAtomicSync } from "./atomic-file";

/**
 * Share link store: an index JSON in the agent dir plus one exported HTML
 * snapshot per share. A share is a point-in-time snapshot — rotating the
 * underlying transcript never rewrites an existing link.
 */

export interface ShareRecord {
  token: string;
  sessionId: string;
  title: string;
  createdAt: string;
  expiresAt: string | null;
}

export function sharesDir(agentDir: string): string {
  return join(agentDir, "omp-web-shares");
}

function indexPath(agentDir: string): string {
  return join(sharesDir(agentDir), "index.json");
}

function readIndex(agentDir: string): ShareRecord[] {
  try {
    const raw = readFileSync(indexPath(agentDir), "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((r): r is ShareRecord => {
      if (!r || typeof r !== "object") return false;
      const rec = r as Record<string, unknown>;
      return typeof rec.token === "string" && typeof rec.sessionId === "string";
    });
  } catch {
    return [];
  }
}

function writeIndex(agentDir: string, records: ShareRecord[]): void {
  mkdirSync(sharesDir(agentDir), { recursive: true });
  writePrivateFileAtomicSync(indexPath(agentDir), JSON.stringify(records, null, 2));
}

export function listShares(agentDir: string): ShareRecord[] {
  return readIndex(agentDir).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export function getShare(agentDir: string, token: string): ShareRecord | null {
  return readIndex(agentDir).find((s) => s.token === token) ?? null;
}

export function shareHtmlPath(agentDir: string, token: string): string {
  return join(sharesDir(agentDir), `${token}.html`);
}

/** Resolves a share to its snapshot html when present and unexpired. */
export function resolveShareHtml(agentDir: string, token: string): { htmlPath: string; share: ShareRecord } | null {
  const share = getShare(agentDir, token);
  if (!share) return null;
  if (share.expiresAt && Date.parse(share.expiresAt) < Date.now()) return null;
  const htmlPath = shareHtmlPath(agentDir, token);
  if (!existsSync(htmlPath)) return null;
  return { htmlPath, share };
}

export interface CreateShareOptions {
  sessionId: string;
  title: string;
  /** Days until expiry, null = never. */
  ttlDays?: number | null;
}

export function createShare(agentDir: string, options: CreateShareOptions): ShareRecord {
  const { sessionId, title, ttlDays } = options;
  const token = randomBytes(12).toString("hex");
  const createdAt = new Date().toISOString();
  const expiresAt = typeof ttlDays === "number" && ttlDays > 0
    ? new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000).toISOString()
    : null;

  const record: ShareRecord = { token, sessionId, title, createdAt, expiresAt };
  const records = readIndex(agentDir);
  records.push(record);
  writeIndex(agentDir, records);
  return record;
}

/** Removes a share (index + snapshot html). Returns false when unknown. */
export function revokeShare(agentDir: string, token: string): boolean {
  const records = readIndex(agentDir);
  const next = records.filter((s) => s.token !== token);
  if (next.length === records.length) return false;
  writeIndex(agentDir, next);
  try {
    unlinkSync(shareHtmlPath(agentDir, token));
  } catch {
    // snapshot already gone
  }
  return true;
}

/** Prunes expired shares from the index and disk. */
export function pruneExpiredShares(agentDir: string): number {
  const now = Date.now();
  const records = readIndex(agentDir);
  const expired = records.filter((s) => s.expiresAt && Date.parse(s.expiresAt) < now);
  if (expired.length === 0) return 0;
  writeIndex(agentDir, records.filter((s) => !expired.includes(s)));
  for (const share of expired) {
    try {
      unlinkSync(shareHtmlPath(agentDir, share.token));
    } catch {
      // already gone
    }
  }
  return expired.length;
}

export function normalizeTtlDays(value: unknown): number | null | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  if (!Number.isInteger(value) || value < 1 || value > 365) return undefined;
  return value;
}