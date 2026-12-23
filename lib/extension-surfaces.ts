/**
 * Extension UI-surface snapshot: what loaded extensions contribute to the
 * transcript and shell (hooks, tools, custom message renderers, commands,
 * link schemes, transcript/text/thinking renderers, flags, shortcuts).
 *
 * The browser cannot run pi-tui JSX, so renderer *bodies* stay in omp's
 * terminal engine — this is the honest introspection surface: names, counts,
 * and where each contribution applies.
 */

export interface ExtensionSurface {
  path: string;
  label: string | undefined;
  /** Event hook names the extension handles, sorted. */
  handlers: string[];
  /** Tool names it registers (or activates), sorted. */
  tools: string[];
  /** Custom message renderer types ("tool rows"), sorted. */
  messageRenderers: string[];
  /** Slash-command names, sorted. */
  commands: string[];
  /** Claimed link schemes, sorted. */
  linkSchemes: string[];
  transcriptPresenterCount: number;
  textRendererCount: number;
  thinkingRendererCount: number;
  flags: string[];
  shortcuts: string[];
}

function mapKeys<T>(map: Map<string, T> | undefined): string[] {
  if (!map) return [];
  return [...map.keys()].sort((a, b) => (a < b ? -1 : 1));
}

function arrayOf<T>(value: readonly T[] | undefined): T[] {
  return value ? [...value] : [];
}

type ExtensionLike = {
  path: string;
  label?: string;
  handlers?: Map<string, unknown> | unknown;
  tools?: Map<string, unknown> | unknown;
  messageRenderers?: Map<string, unknown> | unknown;
  commands?: Map<string, unknown> | unknown;
  linkSchemes?: readonly string[] | unknown;
  transcriptPresenters?: readonly unknown[] | unknown;
  assistantTextRenderers?: readonly unknown[] | unknown;
  assistantThinkingRenderers?: readonly unknown[] | unknown;
  flags?: Map<string, unknown> | unknown;
  shortcuts?: Map<string, unknown> | unknown;
};

/** Snaps one Extension into the serializable surface shape (defensive). */
export function snapshotExtensionSurface(extension: ExtensionLike): ExtensionSurface {
  const asMap = (value: unknown): Map<string, unknown> | undefined =>
    value instanceof Map ? value : undefined;
  return {
    path: extension.path,
    label: extension.label,
    handlers: mapKeys(asMap(extension.handlers)),
    tools: mapKeys(asMap(extension.tools)),
    messageRenderers: mapKeys(asMap(extension.messageRenderers)),
    commands: mapKeys(asMap(extension.commands)),
    linkSchemes: (Array.isArray(extension.linkSchemes) ? extension.linkSchemes : []).sort(),
    transcriptPresenterCount: Array.isArray(extension.transcriptPresenters)
      ? extension.transcriptPresenters.length
      : 0,
    textRendererCount: Array.isArray(extension.assistantTextRenderers)
      ? extension.assistantTextRenderers.length
      : 0,
    thinkingRendererCount: Array.isArray(extension.assistantThinkingRenderers)
      ? extension.assistantThinkingRenderers.length
      : 0,
    flags: mapKeys(asMap(extension.flags)),
    shortcuts: mapKeys(asMap(extension.shortcuts)),
  };
}

export function summarizeSurface(surface: ExtensionSurface): string[] {
  const parts: string[] = [];
  if (surface.tools.length > 0) parts.push(`${surface.tools.length} tool${surface.tools.length === 1 ? "" : "s"}`);
  if (surface.handlers.length > 0) parts.push(`${surface.handlers.length} hook${surface.handlers.length === 1 ? "" : "s"}`);
  if (surface.messageRenderers.length > 0) parts.push(`${surface.messageRenderers.length} message renderer${surface.messageRenderers.length === 1 ? "" : "s"}`);
  if (surface.commands.length > 0) parts.push(`${surface.commands.length} command${surface.commands.length === 1 ? "" : "s"}`);
  if (surface.linkSchemes.length > 0) parts.push(`${surface.linkSchemes.length} link scheme${surface.linkSchemes.length === 1 ? "" : "s"}`);
  if (surface.transcriptPresenterCount > 0) parts.push(`${surface.transcriptPresenterCount} transcript presenter`);
  if (surface.textRendererCount > 0) parts.push(`${surface.textRendererCount} text renderer${surface.textRendererCount === 1 ? "" : "s"}`);
  if (surface.thinkingRendererCount > 0) parts.push(`${surface.thinkingRendererCount} thinking renderer${surface.thinkingRendererCount === 1 ? "" : "s"}`);
  if (surface.flags.length > 0) parts.push(`${surface.flags.length} flag${surface.flags.length === 1 ? "" : "s"}`);
  if (surface.shortcuts.length > 0) parts.push(`${surface.shortcuts.length} shortcut${surface.shortcuts.length === 1 ? "" : "s"}`);
  return parts.length > 0 ? parts : ["no UI contributions"];
}