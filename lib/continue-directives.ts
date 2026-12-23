import { getLocalePlugin, getSupportedLocales } from "./i18n/registry";
import { translateMessage } from "./i18n/format";
import type { Locale } from "./i18n/types";

/**
 * Display label for a resume shortcut (`.` / `c`) in the UI's current locale
 * (`pi-locale`, the same key useI18n reads). The server announces the resume
 * with a `continue_shortcut` event, and useAgentSession surfaces the persisted
 * directive as a transient notice — the label is what the notice shows.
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