"use client";

import { useCallback, useRef, useState, useSyncExternalStore } from "react";

/**
 * Whether a block type (thinking / bash / todo / edit / ask) starts collapsed
 * in the transcript. A pure browser preference (the settings panel writes it)
 * — stored in localStorage, never in omp config, because one browser's reading
 * hygiene is not another's. Per-type keys; the old single "thinking" key is
 * migrated on first read.
 */
export type BlockKind = "thinking" | "bash" | "todo" | "edit" | "ask" | "tool";

const STORAGE_PREFIX = "omp-block-collapsed-default-";
const CARD_STORAGE_PREFIX = "omp-card-collapsed:";
const LEGACY_THINKING_KEY = "omp-thinking-collapsed-default";
const DEFAULT_COLLAPSED: Record<BlockKind, boolean> = {
  thinking: false,
  bash: false,
  todo: false,
  edit: false,
  ask: false,
  // Regular tool cards (write, grep, …) have always opened collapsed; "tool"
  // exists so a hand toggle on one card is remembered per card, like the rest.
  tool: true,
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
  const tool = useBlockCollapseDefault("tool");
  return { thinking, bash, todo, edit, ask, tool };
}

export function useBlockCollapseDefault(kind: BlockKind): boolean {
  return useSyncExternalStore(subscribe, getSnapshot(kind), getServerSnapshot(kind));
}

// --- Per-card collapse memory ---
//
// A hand toggle on one tool card is remembered for that card (keyed by its
// tool call id), so the global default only applies to cards the user has
// never touched. The two layers combine: override ?? default.

function readCardCollapse(cardId: string): boolean | null {
  try {
    const stored = window.localStorage.getItem(`${CARD_STORAGE_PREFIX}${cardId}`);
    return stored === null ? null : stored === "true";
  } catch {
    return null;
  }
}

function writeCardCollapse(cardId: string, collapsed: boolean): void {
  try {
    // Store the choice literally in both directions: a card the user opened
    // against a collapsed default must stay open too, and a stored value
    // always beats the kind default thereafter.
    window.localStorage.setItem(`${CARD_STORAGE_PREFIX}${cardId}`, String(collapsed));
  } catch {
    // Storage unavailable: the choice lasts for this page load.
  }
}

/**
 * Collapsed state for one tool card: the card's own remembered choice when the
 * user has toggled it, otherwise the kind's global default. A hand toggle is
 * remembered per card (both directions), so a card you opened or closed once
 * keeps that state across reloads and stops following the global default.
 */
export function useCardCollapse(kind: BlockKind, cardId: string | null): [collapsed: boolean, toggle: () => void] {
  const globalDefault = useBlockCollapseDefault(kind);
  const [override, setOverride] = useState<boolean | null>(() => (cardId ? readCardCollapse(cardId) : null));
  const globalDefaultRef = useRef(globalDefault);
  globalDefaultRef.current = globalDefault;
  const toggle = useCallback(() => {
    setOverride((prev) => {
      const current = prev ?? globalDefaultRef.current;
      const next = !current;
      if (cardId) writeCardCollapse(cardId, next);
      return next;
    });
  }, [cardId]);
  return [override ?? globalDefault, toggle];
}