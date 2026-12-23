import assert from "node:assert/strict";
import test from "node:test";

const {
  scanMigrationCandidates,
  migrationDestination,
  isMarkdownSkillFile,
  LEGACY_SKILL_ROOTS,
} = await import("./migration-scan.ts");

const TREE = [
  ".claude/skills/formatting/SKILL.md",
  ".claude/skills/review/SKILL.md",
  ".codex/skills/refactor/SKILL.md",
  ".claude/agents/doc-writer.md",
  ".codex/agents/auditor.md",
  ".agents/agents/architect.md",
  ".claude/mcp.json",
  ".mcp.json",
  ".codex/config.json",
  "src/index.ts",
  "README.md",
];

test("scans skills, agents, mcp and commands from legacy roots", () => {
  const found = scanMigrationCandidates(TREE, new Set());
  const kinds = new Map();
  for (const item of found) kinds.set(item.name, item.kind);
  assert.equal(kinds.get("formatting"), "skill");
  assert.equal(kinds.get("review"), "skill");
  assert.equal(kinds.get("refactor"), "skill");
  assert.equal(kinds.get("doc-writer"), "agent");
  assert.equal(kinds.get("auditor"), "agent");
  assert.equal(kinds.get("architect"), "agent");
  assert.equal(kinds.get(".claude/mcp.json"), "mcp");
  assert.equal(found.some((item) => item.name === ".codex/config.json" && item.kind === "command"), true);
});

test("deduplicates names across tools (first wins) and skips existing omp paths", () => {
  const found = scanMigrationCandidates(TREE.concat([".claude/skills/formatting/SKILL.md"]), new Set());
  const formatting = found.filter((item) => item.name === "formatting");
  assert.equal(formatting.length, 1);

  const withExisting = scanMigrationCandidates(TREE, new Set([".omp/skills/formatting/SKILL.md"]));
  assert.equal(withExisting.some((item) => item.name === "formatting"), false);
});

test("maps candidates to omp destinations", () => {
  const [skill] = scanMigrationCandidates([".claude/skills/formatting/SKILL.md"], new Set());
  assert.deepEqual(migrationDestination(skill), { dir: ".omp/skills/formatting", file: ".omp/skills/formatting/SKILL.md" });
  const [agent] = scanMigrationCandidates([".claude/agents/doc-writer.md"], new Set());
  assert.deepEqual(migrationDestination(agent), { dir: ".omp/agents", file: ".omp/agents/doc-writer.md" });
});

test("recognizes SKILL.md naming with and without a dir prefix", () => {
  assert.equal(isMarkdownSkillFile("SKILL.md"), true);
  assert.equal(isMarkdownSkillFile("formatting/SKILL.md"), true);
  assert.equal(isMarkdownSkillFile("formatting/skill.md"), true);
  assert.equal(isMarkdownSkillFile("notes.md"), false);
});