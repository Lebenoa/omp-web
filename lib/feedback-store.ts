import { randomBytes } from "crypto";
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { getAgentDir } from "@oh-my-pi/pi-coding-agent";
import { writePrivateFileAtomicSync } from "./atomic-file";

/**
 * Local-first feedback store: submissions land in the agent dir as one JSON
 * file. There is no cloud backend, so 'tickets' are the local record — the
 * export surface (plain text / JSON) is what reaches a maintainer.
 */

export type FeedbackKind = "bug" | "feature" | "praise" | "other";

export interface FeedbackTicket {
  id: string;
  kind: FeedbackKind;
  message: string;
  /** Short context: app + omp versions, optionally the session's first line. */
  context: { appVersion: string; ompVersion: string; sessionCwd?: string };
  createdAt: string;
}

export function feedbackFilePath(): string {
  return join(getAgentDir(), "omp-web-feedback.json");
}

function readTickets(): FeedbackTicket[] {
  try {
    const raw = JSON.parse(readFileSync(feedbackFilePath(), "utf8")) as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter((ticket): ticket is FeedbackTicket => {
      if (!ticket || typeof ticket !== "object") return false;
      const record = ticket as Record<string, unknown>;
      return typeof record.id === "string" && typeof record.message === "string";
    });
  } catch {
    return [];
  }
}

function writeTickets(tickets: FeedbackTicket[]): void {
  const file = feedbackFilePath();
  mkdirSync(join(getAgentDir()), { recursive: true });
  writePrivateFileAtomicSync(file, JSON.stringify(tickets, null, 2));
}

/** All submissions, newest first. */
export function listFeedback(): FeedbackTicket[] {
  return readTickets().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

/** One submission; id is the ticket reference. */
export function submitFeedback(input: {
  kind: FeedbackKind;
  message: string;
  context?: { appVersion?: string; ompVersion?: string; sessionCwd?: string };
}): FeedbackTicket {
  const ticket: FeedbackTicket = {
    id: randomBytes(6).toString("hex"),
    kind: input.kind,
    message: input.message,
    context: {
      appVersion: input.context?.appVersion ?? "",
      ompVersion: input.context?.ompVersion ?? "",
      sessionCwd: input.context?.sessionCwd,
    },
    createdAt: new Date().toISOString(),
  };
  const tickets = readTickets();
  tickets.push(ticket);
  writeTickets(tickets);
  return ticket;
}

export function deleteFeedback(id: string): boolean {
  const tickets = readTickets();
  const next = tickets.filter((ticket) => ticket.id !== id);
  if (next.length === tickets.length) return false;
  writeTickets(next);
  return true;
}

/** Human-readable export of one ticket (or all when id is missing). */
export function renderFeedbackText(ticket: FeedbackTicket): string {
  return [
    `[${ticket.kind}] ${ticket.createdAt}`,
    `id: ${ticket.id}`,
    `app: ${ticket.context.appVersion || "?"} · omp: ${ticket.context.ompVersion || "?"}`,
    ticket.context.sessionCwd ? `cwd: ${ticket.context.sessionCwd}` : "",
    "",
    ticket.message,
  ].filter((line) => line !== "").join("\n");
}