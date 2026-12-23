"use client";

import { useSyncExternalStore } from "react";

/**
 * Which shortcut sends the message: plain Enter (Shift+Enter = newline) or
 * Ctrl/Cmd+Enter (plain Enter = newline, Slack-style). A pure browser
 * preference, stored in localStorage like the thinking-collapse default —
 * one person's terminal habits are not another's.
 */
export type SendKeybinding = "enter" | "ctrl-enter";

const STORAGE_KEY = "omp-send-keybinding";
const DEFAULT: SendKeybinding = "enter";

const listeners = new Set<() => void>();
let value: SendKeybinding | null = null;

function readStored(): SendKeybinding {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored === "ctrl-enter" ? "ctrl-enter" : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

function getValue(): SendKeybinding {
  if (value === null) value = readStored();
  return value;
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

function getSnapshot(): SendKeybinding {
  return getValue();
}

/** SSR and hydration render the default; the client value applies after mount. */
function getServerSnapshot(): SendKeybinding {
  return DEFAULT;
}

export function setSendKeybinding(next: SendKeybinding): void {
  value = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Storage unavailable: the setting applies for this page load.
  }
  listeners.forEach((callback) => callback());
}

export function useSendKeybinding(): SendKeybinding {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}