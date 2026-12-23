import type { WebAuthStoreOptions } from "../bin/web-auth-store.js";
import { verifyToken } from "../bin/pair-store.js";

/**
 * Pairing token accepted in addition to the password. The Proxy passes the
 * `omp_pair` cookie here: a live device token bypasses Basic auth — that is
 * the whole point of scanning the QR — while a missing/invalid token falls
 * through to the normal password decision.
 */
export function isPairTokenValid(token: string | undefined): boolean {
  if (!token) return false;
  return verifyToken(token);
}

export type { WebAuthStoreOptions };

/** Outcome of checking one request's credentials (pair token included). */
export type WebAuthDecisionWithPair = "allow" | "unauthorized" | "unavailable";