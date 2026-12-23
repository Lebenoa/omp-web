/**
 * Pure helpers for the agent ("bot") roster: sorting, classification and the
 * compact shape served to the browser. Tested independently of discovery.
 */

export type AgentSource = "bundled" | "user" | "project";

export interface AgentSummary {
  name: string;
  description: string;
  source: AgentSource;
  model: string[];
  tools: string[];
  spawns: string[] | "*" | null;
  mcp: string[];
  skills: string[];
  thinkingLevel: string | null;
}

export const SOURCE_PRECEDENCE: AgentSource[] = ["project", "user", "bundled"];

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/** Snaps a discovered AgentDefinition into the compact roster shape. */
export function summarizeAgent(def: {
  name: string;
  description: string;
  source: AgentSource;
  model?: string[];
  tools?: string[];
  spawns?: string[] | "*";
  mcp?: string[];
  skills?: string[];
  thinkingLevel?: string;
}): AgentSummary {
  return {
    name: def.name,
    description: def.description ?? "",
    source: def.source,
    model: stringArray(def.model),
    tools: stringArray(def.tools),
    spawns: def.spawns && def.spawns !== "*" ? stringArray(def.spawns) : (def.spawns ?? null),
    mcp: stringArray(def.mcp),
    skills: stringArray(def.skills),
    thinkingLevel: def.thinkingLevel ?? null,
  };
}

/** Roster order: project first, then user, then bundled; alphabetical within. */
export function sortAgents<T extends { name: string; source: AgentSource }>(agents: T[]): T[] {
  const precedence = new Map<AgentSource, number>(SOURCE_PRECEDENCE.map((source, index) => [source, index]));
  return [...agents].sort((a, b) => {
    const bySource = (precedence.get(a.source) ?? 9) - (precedence.get(b.source) ?? 9);
    return bySource !== 0 ? bySource : a.name < b.name ? -1 : 1;
  });
}

/** One-line human summary for the roster card. */
export function agentBadgeParts(summary: AgentSummary): Array<{ kind: string; text: string }> {
  const parts: Array<{ kind: string; text: string }> = [];
  if (summary.model.length > 0) parts.push({ kind: "model", text: summary.model.join(", ") });
  if (summary.tools.length > 0) parts.push({ kind: "tools", text: `${summary.tools.length} tools` });
  if (summary.spawns && summary.spawns !== "*") parts.push({ kind: "spawns", text: `spawns: ${summary.spawns.length}` });
  if (summary.thinkingLevel) parts.push({ kind: "thinking", text: summary.thinkingLevel });
  if (parts.length === 0) parts.push({ kind: "plain", text: "defaults" });
  return parts;
}