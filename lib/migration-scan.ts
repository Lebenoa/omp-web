/**
 * Migration scan: discovers legacy agent-tool configuration inside a project
 * (Claude Code, Codex, Gemini-era `.agents`) that omp adopts — skills, named
 * agents, MCP servers and slash commands — and reports what an apply would
 * import into the omp layout. Pure path logic, unit-tested.
 */

export interface MigrationSource {
  /** `.claude` | `.codex` | `.agents` | `.` */
  tool: string;
  /** Root that owns the entry. */
  root: string;
  /** Relative path from the project root. */
  relPath: string;
  kind: "skill" | "agent" | "mcp" | "command";
  /** Name derived from the file/entry. */
  name: string;
}

/** The exact names omp's own skill loader discovers (`~/.omp/agent/skills`). */
export function isMarkdownSkillFile(relPath: string): boolean {
  return /^\.?[^/]*\/?SKILL\.md$/i.test(relPath) || relPath.toLowerCase().endsWith("/skill.md");
}

/** Legacy skill dirs omp historically read (dropped config roots, AGENTS.md). */
export const LEGACY_SKILL_ROOTS: ReadonlyArray<{ tool: string; dir: string }> = [
  { tool: ".claude", dir: ".claude/skills" },
  { tool: ".codex", dir: ".codex/skills" },
  { tool: ".agents", dir: ".agents/skills" },
  { tool: ".gemini", dir: ".gemini/skills" },
];

export const LEGACY_AGENT_ROOTS: ReadonlyArray<{ tool: string; dir: string }> = [
  { tool: ".claude", dir: ".claude/agents" },
  { tool: ".codex", dir: ".codex/agents" },
  { tool: ".agents", dir: ".agents/agents" },
];

export const LEGACY_MCP_FILES: ReadonlyArray<{ tool: string; file: string }> = [
  { tool: ".claude", file: ".claude/mcp.json" },
  { tool: ".claude", file: ".claude/settings.json" },
  { tool: ".", file: ".mcp.json" },
];

export const LEGACY_COMMAND_FILES: ReadonlyArray<{ tool: string; file: string }> = [
  { tool: ".codex", file: ".codex/config.json" },
];

/**
 * Scan a project tree (the caller hands relative paths with a marker) for
 * importable artifacts. `entries` are paths relative to the project root.
 */
export function scanMigrationCandidates(entries: readonly string[], existingOmp: ReadonlySet<string>): MigrationSource[] {
  const results: MigrationSource[] = [];
  const seen = new Set<string>();

  const push = (source: MigrationSource) => {
    const destination = source.kind === "skill"
      ? `.omp/skills/${source.name}`
      : source.kind === "agent"
        ? `.omp/agents/${source.name}.md`
        : source.kind === "mcp"
          ? ".omp/mcp.json"
          : source.kind === "command"
            ? ".omp/commands.json"
            : null;
    const alreadyPresent = destination !== null && (
      existingOmp.has(destination) || existingOmp.has(destination + "/SKILL.md")
    );
    const key = `${source.kind}:${source.name}`;
    if (alreadyPresent || seen.has(key)) return;
    seen.add(key);
    results.push(source);
  };

  for (const tool of [...LEGACY_AGENT_ROOTS]) {
    const prefix = `${tool.dir}/`;
    for (const relPath of entries) {
      if (relPath.endsWith(".md") && relPath.startsWith(prefix)) {
        const name = relPath.slice(prefix.length).replace(/\.md$/, "");
        if (name && !name.includes("/")) {
          push({ tool: tool.tool, root: tool.dir, relPath, kind: "agent", name });
        }
      }
    }
  }

  for (const tool of [...LEGACY_SKILL_ROOTS]) {
    const prefix = `${tool.dir}/`;
    for (const relPath of entries) {
      if (!relPath.startsWith(prefix)) continue;
      if (isMarkdownSkillFile(relPath.slice(prefix.length)) || /SKILL\.md$/i.test(relPath)) {
        const dir = relPath.slice(prefix.length).split("/")[0];
        if (dir) push({ tool: tool.tool, root: tool.dir, relPath, kind: "skill", name: dir });
      }
    }
  }

  for (const mcp of LEGACY_MCP_FILES) {
    if (entries.includes(mcp.file)) {
      push({ tool: mcp.tool, root: ".", relPath: mcp.file, kind: "mcp", name: mcp.file });
    }
  }

  for (const cmd of LEGACY_COMMAND_FILES) {
    if (entries.includes(cmd.file)) {
      push({ tool: cmd.tool, root: ".", relPath: cmd.file, kind: "command", name: cmd.file });
    }
  }

  return results;
}

/** Destination paths in the omp layout for a candidate. */
export function migrationDestination(source: MigrationSource): { dir: string; file: string } | null {
  if (source.kind === "skill") {
    return { dir: `.omp/skills/${source.name}`, file: `.omp/skills/${source.name}/SKILL.md` };
  }
  if (source.kind === "agent") {
    return { dir: `.omp/agents`, file: `.omp/agents/${source.name}.md` };
  }
  if (source.kind === "mcp") {
    return { dir: `.omp`, file: `.omp/mcp.json` };
  }
  if (source.kind === "command") {
    return { dir: `.omp`, file: `.omp/commands.json` };
  }
  return null;
}