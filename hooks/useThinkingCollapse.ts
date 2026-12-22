"use client";

import { useSyncExternalStore } from "react";

/**
 * Whether thinking blocks start collapsed. A pure browser preference (the
 * settings panel writes it) — stored in localStorage, never in omp config,
 * because one browser's reading hygiene is not another's.
 */
const STORAGE_KEY = "omp-thinking-collapsed-default";
const DEFAULT_COLLAPSED = false;

const listeners = new Set<() => void>();
let value: boolean | null = null;

function readStored(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "true";
  } catch {
    return DEFAULT_COLLAPSED;
  }
}

function getValue(): boolean {
  if (value === null) value = readStored();
  return value;
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

function getSnapshot(): boolean {
  return getValue();
}

/** SSR and hydration render the default; the client value applies after mount. */
function getServerSnapshot(): boolean {
  return DEFAULT_COLLAPSED;
}

export function setCollapsedByDefault(next: boolean): void {
  value = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, String(next));
  } catch {
    // Storage unavailable: the setting applies for this page load.
  }
  listeners.forEach((callback) => callback());
}

export function useThinkingCollapseDefault(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}