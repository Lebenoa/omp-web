import { test } from "node:test";
import assert from "node:assert/strict";
import { deriveModelTrajectory, resolveModelName } from "./model-trajectory.ts";

const assistant = (model, extra = {}) => ({ role: "assistant", messageId: "a", provider: model.split("/")[0], model: model.split("/")[1] ?? model, ...extra });
const user = (text = "hi") => ({ role: "user", messageId: "u", content: text });

test("groups consecutive same-model assistant messages", () => {
  const msgs = [user(), assistant("providerA/gpt-x"), assistant("providerA/gpt-x"), assistant("providerA/gpt-x")];
  const t = deriveModelTrajectory(msgs);
  assert.equal(t.segments.length, 1);
  assert.equal(t.segments[0].messageCount, 3);
  assert.equal(t.segments[0].key, "providerA:gpt-x");
  assert.equal(t.switchCount, 0);
});

test("splits segments on a model switch", () => {
  const msgs = [
    user(),
    assistant("providerA/gpt-x"),
    assistant("providerA/gpt-x"),
    assistant("providerB/claude"),
    assistant("providerB/claude"),
  ];
  const t = deriveModelTrajectory(msgs);
  assert.equal(t.segments.length, 2);
  assert.deepEqual(t.segments.map((s) => s.key), ["providerA:gpt-x", "providerB:claude"]);
  assert.equal(t.switchCount, 1);
  assert.deepEqual(t.segments.map((s) => s.messageCount), [2, 2]);
  assert.equal(t.segments[1].fromIdx, 3);
  assert.equal(t.segments[1].toIdx, 4);
});

test("messages without a model continue the current segment", () => {
  const msgs = [user(), assistant("providerA/gpt-x"), { role: "assistant", messageId: "m" }, assistant("providerA/gpt-x")];
  const t = deriveModelTrajectory(msgs);
  assert.equal(t.segments.length, 1);
  assert.equal(t.segments[0].messageCount, 3);
});

test("leading assistant messages without a model open an unknown segment", () => {
  const msgs = [{ role: "assistant", messageId: "m", content: "x" }, assistant("providerA/gpt-x")];
  const t = deriveModelTrajectory(msgs);
  assert.equal(t.segments.length, 2);
  assert.equal(t.segments[0].model, null);
  assert.equal(t.segments[0].key, "unknown:1");
});

test("counts the user prompts a segment answered", () => {
  const msgs = [
    user("one"),
    assistant("providerA/gpt-x"),
    user("two"),
    user("three"),
    assistant("providerA/gpt-x"),
  ];
  const t = deriveModelTrajectory(msgs);
  assert.equal(t.segments.length, 1);
  assert.equal(t.segments[0].userTurnCount, 3);
});

test("records first/last timestamps of a segment", () => {
  const msgs = [
    assistant("providerA/gpt-x", { timestamp: 1000 }),
    assistant("providerA/gpt-x", { timestamp: 2000 }),
    assistant("providerB/claude", { timestamp: 3000 }),
  ];
  const t = deriveModelTrajectory(msgs);
  assert.equal(t.segments[0].startTime, 1000);
  assert.equal(t.segments[0].endTime, 2000);
  assert.equal(t.segments[1].startTime, 3000);
});

test("ignores non-assistant messages entirely", () => {
  const msgs = [user(), { role: "toolResult", messageId: "r", content: [] }];
  const t = deriveModelTrajectory(msgs);
  assert.equal(t.segments.length, 0);
  assert.equal(t.switchCount, 0);
});

test("resolveModelName prefers the qualified key then falls back", () => {
  const names = { "providerA:gpt-x": "GPT-X turbo", "gpt-x": "gpt-x" };
  assert.equal(resolveModelName({ provider: "providerA", model: "gpt-x" }, names), "GPT-X turbo");
  assert.equal(resolveModelName({ provider: "nope", model: "gpt-x" }, names), "gpt-x");
  assert.equal(resolveModelName({ provider: "nope", model: "nonexistent" }, names), "nope:nonexistent");
  assert.equal(resolveModelName({ provider: null, model: null }, undefined), "Unknown model");
});