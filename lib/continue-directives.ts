import type { AgentMessage } from "./types";
import { getLocalePlugin, getSupportedLocales } from "./i18n/registry";
import { translateMessage } from "./i18n/format";
import type { Locale } from "./i18n/types";

/**
 * Continue shortcuts (`.` / `c`) resume the agent without writing a user
 * message to the session file, so the browser's transcript would lose the
 * user's input the moment the reload after `prompt_done` runs. These helpers
 * synthesize the "Continue" bubble locally: the server announces a resume with
 * a `continue_shortcut` event, the bubble is relabeled immediately, and the
 * directive is re-applied on every transcript reload so it stays while the
 * tab lives. A full page reload drops the directive — the file is the truth
 * there, exactly as in the TUI.
 */
export const SYNTHETIC_CONTINUE_FIELD = "syntheticContinueAt";

export interface ContinueDirective {
  /** Timestamp of the resume; the bubble sits right before the first later message. */
  at: number;
  /** Display text of the bubble. */
  text: string;
}

type DirectiveStore = Record<string, ContinueDirective[]>;
const DIRECTIVES_STORE_KEY = "__ompContinueDirectives";
const MAX_DIRECTIVES_PER_SESSION = 128;

function getStore(): DirectiveStore {
  const g = globalThis as unknown as { [DIRECTIVES_STORE_KEY]?: DirectiveStore };
  g[DIRECTIVES_STORE_KEY] ??= {};
  return g[DIRECTIVES_STORE_KEY];
}

/** The bubble label, in the UI's current locale (`pi-locale`, same key useI18n reads). */
export function continueShortcutLabel(): string {
  let locale: Locale = "en";
  try {
    const stored = window.localStorage.getItem("pi-locale");
    if (stored === "en" || stored === "zh-CN") locale = stored;
  } catch {
    // Storage unavailable: fall back to the browser language.
  }
  const messages: Record<string, Record<string, string>> = {};
  for (const id of getSupportedLocales()) {
    const plugin = getLocalePlugin(id);
    if (plugin) messages[id] = plugin.messages;
  }
  return translateMessage(locale, "chat.continueMessage", messages);
}

export function recordContinueDirective(sessionId: string, at: number, text: string): void {
  const store = getStore();
  const list = (store[sessionId] ??= []);
  list.push({ at, text });
  if (list.length > MAX_DIRECTIVES_PER_SESSION) list.splice(0, list.length - MAX_DIRECTIVES_PER_SESSION);
}

/**
 * Splice the recorded "Continue" bubbles into a freshly loaded transcript.
 * Idempotent per directive: each produces exactly one bubble at the position
 * where the resumption happened, however many times the file reloads.
 */
export function injectContinueDirectives(sessionId: string, messages: AgentMessage[]): AgentMessage[] {
  const directives = getStore()[sessionId];
  if (!directives?.length) return messages;
  let result = messages;
  for (const directive of [...directives].sort((a, b) => a.at - b.at)) {
    const index = result.findIndex((message) => {
      const ts = (message as { timestamp?: unknown }).timestamp;
      return typeof ts === "number" && ts > directive.at;
    });
    const bubble = {
      role: "user" as const,
      content: directive.text,
      timestamp: directive.at,
      [SYNTHETIC_CONTINUE_FIELD]: directive.at,
    } as AgentMessage;
    result = index === -1
      ? [...result, bubble]
      : [...result.slice(0, index), bubble, ...result.slice(index)];
  }
  return result;
}