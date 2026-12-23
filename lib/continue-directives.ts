import { getLocalePlugin, getSupportedLocales } from "./i18n/registry";
import { translateMessage } from "./i18n/format";
import type { Locale } from "./i18n/types";

/** The banner state: derived from the file's persisted continue directive. */
export interface ContinueBanner {
  sessionId: string;
  /** Entry id of the directive in the session file; null while only optimistically known. */
  id: string | null;
  at: number;
  text: string;
}

const DISMISS_PREFIX = "omp-continue-banner-dismissed:";

/** A dismissed directive stays dismissed across reloads (keyed by its file entry id). */
export function isContinueBannerDismissed(sessionId: string, id: string): boolean {
  try {
    return window.localStorage.getItem(`${DISMISS_PREFIX}${sessionId}:${id}`) === "1";
  } catch {
    return false;
  }
}

export function rememberContinueBannerDismissed(sessionId: string, id: string): void {
  try {
    window.localStorage.setItem(`${DISMISS_PREFIX}${sessionId}:${id}`, "1");
  } catch {
    // Storage unavailable: dismissal lasts until the next reload.
  }
}

/**
 * Display label for a resume shortcut (`.` / `c`) banner, in the UI's current
 * locale (`pi-locale`, the same key useI18n reads). The server announces the
 * resume with a `continue_shortcut` event; useAgentSession turns that into the
 * banner state ChatWindow renders above the transcript.
 */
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