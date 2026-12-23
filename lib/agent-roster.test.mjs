import assert from "node:assert/strict";
import test from "node:test";

const { summarizeAgent, sortAgents, agentBadgeParts } = await import("./agent-roster.ts");

test("summarizes a discovered agent definition", () => {
  const summary = summarizeAgent({
    name: "doc-writer",
    description: "Writes docs",
    source: "project",
    model: ["@task"],
    tools: ["read", "write"],
    spawns: ["scout", "reviewer"],
    mcp: ["local"],
    skills: ["markdown"],
    thinkingLevel: "high",
  });
  assert.equal(summary.name, "doc-writer");
  assert.deepEqual(summary.model, ["@task"]);
  assert.deepEqual(summary.tools, ["read", "write"]);
  assert.deepEqual(summary.spawns, ["scout", "reviewer"]);
  assert.deepEqual(summary.mcp, ["local"]);
  assert.deepEqual(summary.skills, ["markdown"]);
  assert.equal(summary.thinkingLevel, "high");
});

test("treats a '*' spawns list and missing fields null/empty", () => {
  const summary = summarizeAgent({ name: "sonic", description: "", source: "bundled", spawns: "*" });
  assert.equal(summary.spawns, "*");
  assert.deepEqual(summary.model, []);
  assert.equal(summary.thinkingLevel, null);
});

test("sorts by source precedence then name", () => {
  const sorted = sortAgents([
    { name: "zebra", source: "project" },
    { name: "aardvark", source: "bundled" },
    { name: "task", source: "bundled" },
    { name: "alpha", source: "user" },
  ]);
  assert.deepEqual(sorted.map((a) => a.name), ["zebra", "alpha", "aardvark", "task"]);
});

test("builds badge parts with sensible fallbacks", () => {
  const summary = summarizeAgent({ name: "x", description: "", source: "bundled" });
  const parts = agentBadgeParts(summary);
  assert.deepEqual(parts, [{ kind: "plain", text: "defaults" }]);
  const rich = summarizeAgent({
    name: "y",
    description: "",
    source: "project",
    model: ["@smol"],
    tools: ["read"],
    thinkingLevel: "low",
  });
  const texts = agentBadgeParts(rich).map((part) => part.kind);
  assert.ok(texts.includes("model") && texts.includes("tools") && texts.includes("thinking"));
});