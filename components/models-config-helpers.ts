export interface CompatEntry {
  compat?: Record<string, unknown>;
}

export interface HeaderRow {
  id: number;
  name: string;
  value: string;
}

// ── Thinking effort map ──────────────────────────────────────────────────────
//
// omp's models.yml schema gives a custom reasoning model a `thinking` block:
// `{ mode, efforts, effortMap?, defaultLevel? }` where `effortMap` remaps a
// canonical effort tier (minimal..max) to the wire string sent as
// `reasoning_effort`. An unmapped tier is sent verbatim, so only overrides
// need entries. (`mode: "effort"` is the openai-completions transport; a
// hand-written block keeps whatever mode it declares.)

export const THINKING_EFFORT_LEVELS = ["minimal", "low", "medium", "high", "xhigh", "max"] as const;

export interface ThinkingBlockInput {
  /** omp's ThinkingControlMode; "effort" is the openai-completions default. */
  mode: string;
  /** Supported depths; the schema requires this (or a legacy range). */
  efforts?: string[];
  /** Canonical tier → wire value sent as `reasoning_effort`. */
  effortMap?: Record<string, string>;
  defaultLevel?: string;
  [key: string]: unknown;
}

export interface ThinkingEntry {
  thinking?: ThinkingBlockInput;
}

/** The model's configured wire-value overrides, or undefined when identity. */
export function effectiveEffortMap(model: ThinkingEntry): Record<string, string> | undefined {
  const map = model.thinking?.effortMap;
  return map && Object.keys(map).length ? map : undefined;
}

/**
 * Write one tier's override; `undefined` restores the identity mapping.
 * Creates a schema-valid `thinking` block on first write (the schema requires
 * `mode` + `efforts`) and drops the block's `effortMap` once it is empty.
 */
export function setEffortMapEntry<T extends ThinkingEntry>(model: T, level: string, value: string | undefined): T {
  const thinking: ThinkingBlockInput = model.thinking ?? { mode: "effort", efforts: [...THINKING_EFFORT_LEVELS] };
  const map = { ...(thinking.effortMap ?? {}) };
  if (value === undefined) delete map[level];
  else map[level] = value;
  const next = { ...thinking };
  if (Object.keys(map).length) next.effortMap = map;
  else delete next.effortMap;
  return { ...model, thinking: next };
}

/** Drop every override at once; the block itself stays (mode + efforts remain valid). */
export function clearEffortMap<T extends ThinkingEntry>(model: T): T {
  if (!model.thinking) return model;
  const { effortMap: _drop, ...thinking } = model.thinking;
  return { ...model, thinking };
}

export function setCompatBool<T extends CompatEntry>(entry: T, key: string, value: boolean): T {
  return {
    ...entry,
    compat: { ...(entry.compat ?? {}), [key]: value },
  };
}

export function updateHeaderRow(
  rows: readonly HeaderRow[],
  id: number,
  changes: Partial<Pick<HeaderRow, "name" | "value">>,
): HeaderRow[] {
  return rows.map((row) => row.id === id ? { ...row, ...changes } : row);
}

export function serializeHeaderRows(rows: readonly HeaderRow[]): Record<string, string> | undefined {
  const headers: Record<string, string> = {};
  for (const row of rows) {
    const name = row.name.trim();
    if (name) headers[name] = row.value;
  }
  return Object.keys(headers).length ? headers : undefined;
}
