import assert from "node:assert/strict";
import test from "node:test";

const { snapshotExtensionSurface, summarizeSurface } = await import("./extension-surfaces.ts");

test("snapshots an extension's maps and arrays", () => {
  const extension = {
    path: "/home/u/.omp/plugins/agent.ts",
    label: "My Agent",
    handlers: new Map([["before_agent_start", []], ["session_start", []], ["tool_execution_start", []]]),
    tools: new Map([["my_tool", {}]]),
    messageRenderers: new Map([["custom", {}], ["advisor", {}]]),
    commands: new Map([["deploy", {}]]),
    linkSchemes: ["omp-my"],
    transcriptPresenters: [{}, {}],
    assistantTextRenderers: [{}],
    assistantThinkingRenderers: [],
    flags: new Map([["experimental", {}]]),
    shortcuts: new Map([["mod+d", {}]]),
  };
  const surface = snapshotExtensionSurface(extension);
  assert.deepEqual(surface.handlers, ["before_agent_start", "session_start", "tool_execution_start"]);
  assert.deepEqual(surface.tools, ["my_tool"]);
  assert.deepEqual(surface.messageRenderers, ["advisor", "custom"]);
  assert.deepEqual(surface.commands, ["deploy"]);
  assert.deepEqual(surface.linkSchemes, ["omp-my"]);
  assert.equal(surface.transcriptPresenterCount, 2);
  assert.equal(surface.textRendererCount, 1);
  assert.equal(surface.thinkingRendererCount, 0);
  assert.deepEqual(surface.flags, ["experimental"]);
  assert.deepEqual(surface.shortcuts, ["mod+d"]);
  assert.equal(surface.label, "My Agent");
});

test("tolerates partial extensions and undefined collections", () => {
  const surface = snapshotExtensionSurface({ path: "/x", handlers: undefined, tools: undefined });
  assert.equal(surface.handlers.length, 0);
  assert.equal(surface.tools.length, 0);
  assert.equal(surface.linkSchemes.length, 0);
  assert.equal(surface.transcriptPresenterCount, 0);
});

test("summarizes a surface with human counts", () => {
  const surface = snapshotExtensionSurface({
    path: "/x",
    tools: new Map([["a", {}], ["b", {}]]),
    handlers: new Map([["session_start", []]]),
    messageRenderers: new Map(),
    commands: new Map(),
    linkSchemes: [],
  });
  const summary = summarizeSurface(surface).join(" · ");
  assert.match(summary, /2 tools/);
  assert.match(summary, /1 hook/);
  assert.ok(!summary.includes("renderer"));

  const empty = summarizeSurface(snapshotExtensionSurface({ path: "/empty" }));
  assert.deepEqual(empty, ["no UI contributions"]);
});