"use client";

import { useSyncExternalStore } from "react";

/**
 * Whether a block type (thinking / bash / todo / edit / ask) starts collapsed
 * in the transcript. A pure browser preference (the settings panel writes it)
 * — stored in localStorage, never in omp config, because one browser's reading
 * hygiene is not another's. Per-type keys; the old single "thinking" key is
 * migrated on first read.
 */
export type BlockKind = "thinking" | "bash" | "todo" | "edit" | "ask";

const STORAGE_PREFIX = "omp-block-collapsed-default-";
const LEGACY_THINKING_KEY = "omp-thinking-collapsed-default";
const DEFAULT_COLLAPSED: Record<BlockKind, boolean> = {
  thinking: false,
  bash: false,
  todo: false,
  edit: false,
  ask: false,
};

function storageKey(kind: BlockKind): string {
  return `${STORAGE_PREFIX}${kind}`;
}

const listeners = new Set<() => void>();
const values = new Map<BlockKind, boolean>();

function readStored(kind: BlockKind): boolean {
  try {
    const stored = window.localStorage.getItem(storageKey(kind));
    if (stored !== null) return stored === "true";
    // First read of the thinking default: pick up the pre-split key.
    if (kind === "thinking" && window.localStorage.getItem(LEGACY_THINKING_KEY) === "true") return true;
    return DEFAULT_COLLAPSED[kind];
  } catch {
    return DEFAULT_COLLAPSED[kind];
  }
}

function getValue(kind: BlockKind): boolean {
  if (!values.has(kind)) values.set(kind, readStored(kind));
  return values.get(kind)!;
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

function getSnapshot(kind: BlockKind): () => boolean {
  return () => getValue(kind);
}

/** SSR and hydration render the default; the client value applies after mount. */
function getServerSnapshot(kind: BlockKind): () => boolean {
  return () => DEFAULT_COLLAPSED[kind];
}

export function setBlockCollapsedDefault(kind: BlockKind, next: boolean): void {
  values.set(kind, next);
  try {
    window.localStorage.setItem(storageKey(kind), String(next));
  } catch {
    // Storage unavailable: the setting applies for this page load.
  }
  listeners.forEach((callback) => callback());
}

/** Collapse defaults for all block types, for settings panels that show every row. */
export function useBlockCollapseDefaults(): Record<BlockKind, boolean> {
  const thinking = useBlockCollapseDefault("thinking");
  const bash = useBlockCollapseDefault("bash");
  const todo = useBlockCollapseDefault("todo");
  const edit = useBlockCollapseDefault("edit");
  const ask = useBlockCollapseDefault("ask");
  return { thinking, bash, todo, edit, ask };
}

export function useBlockCollapseDefault(kind: BlockKind): boolean {
  return useSyncExternalStore(subscribe, getSnapshot(kind), getServerSnapshot(kind));
}