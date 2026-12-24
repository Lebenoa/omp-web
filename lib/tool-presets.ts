export interface ToolEntry {
  name: string;
  description: string;
  active: boolean;
}

export type ToolPreset = "default" | "full";

export const PRESET_DEFAULT: string[] = ["read", "bash", "edit", "write"];
export const PRESET_FULL: string[] = ["read", "bash", "edit", "write", "grep", "glob"];

const BUILTIN_TOOL_NAMES: Record<string, true> = Object.fromEntries(
  PRESET_FULL.map((name) => [name, true]),
);

export function getPresetFromTools(tools: ToolEntry[]): ToolPreset {
  const activeTools = tools.filter((t) => t.active);

  const active = activeTools
    .map((t) => t.name)
    .filter((name) => BUILTIN_TOOL_NAMES[name] === true)
    .sort()
    .join(",");
  if (active === [...PRESET_FULL].sort().join(",")) return "full";
  return "default";
}

export function getToolNamesForPreset(preset: ToolPreset): string[] {
  if (preset === "full") return [...PRESET_FULL];
  return [...PRESET_DEFAULT];
}
