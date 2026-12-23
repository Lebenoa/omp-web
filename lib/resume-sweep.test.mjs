import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { isInterruptedTail, resetAttemptedForTests } = await jiti.import("./resume-sweep.ts");

function line(obj) { return JSON.stringify(obj); }
const user = (text = "build and swap") => line({ type: "message", id: "u1", message: { role: "user", content: text, attribution: "user" } });
const assistant = (content, extra = {}) => line({ type: "message", id: "a1", message: { role: "assistant", content, ...extra } });
const toolCall = () => [{ type: "toolCall", id: "c1", name: "bash", input: {} }];
const toolResult = (text = "[aborted]", isError = true) => line({ type: "message", id: "t1", message: { role: "toolResult", content: [{ type: "text", text }], isError } });
const devContinue = () => line({ type: "message", id: "d1", message: { role: "developer", content: [{ type: "text", text: "<system-notice>\nContinue." }], synthetic: true, userInitiated: true, attribution: "agent" } });
const modelUsage = () => line({ type: "model_usage", id: "m1", phase: "stop" });

test.beforeEach(() => resetAttemptedForTests());

test("restart kill during tool execution is interrupted", () => {
  const lines = [user(), assistant(toolCall()), toolResult("[aborted]"), assistant([])];
  assert.equal(isInterruptedTail(lines), true);
});

test("bare unanswered prompt is interrupted", () => {
  assert.equal(isInterruptedTail([user("do the thing")]), true);
});

test("unanswered continue directive is interrupted", () => {
  assert.equal(isInterruptedTail([user(), devContinue(), assistant([])]), true);
});

test("completed answer is not interrupted", () => {
  const lines = [user(), assistant([{ type: "text", text: "Deployed." }]), modelUsage()];
  assert.equal(isInterruptedTail(lines), false);
});

test("completed tool batch is not interrupted", () => {
  // A batch that ran to results with no abort marker is not provably cut — the
  // model may simply be mid-generation, and a later text answer settles it.
  const finished = [user(), assistant(toolCall()), toolResult("ok", false), assistant([{ type: "text", text: "all good" }])];
  assert.equal(isInterruptedTail(finished), false);
  const plainBatch = [user(), assistant(toolCall()), toolResult("ok", false)];
  assert.equal(isInterruptedTail(plainBatch), false);
});

test("multi-turn run cut mid-batch after text replies is interrupted", () => {
  // The killer regression: a long run streams many text replies after the
  // user prompt, so "no text anywhere after the prompt" is a false negative.
  const lines = [
    user("first task"),
    assistant([{ type: "text", text: "doing it" }]),
    assistant(toolCall()),
    toolResult("ok", false),
    assistant([{ type: "text", text: "progress update" }]),
    assistant([{ type: "thinking", thinking: "next step" }]),
    toolResult("[aborted]"),
    assistant([]),
  ];
  assert.equal(isInterruptedTail(lines), true);
});

test("synthetic agent messages do not count as the user prompt", () => {
  const lines = [line({ type: "message", id: "s1", message: { role: "user", content: "steer", synthetic: true, attribution: "agent" } }), assistant([{ type: "text", text: "ok" }])];
  assert.equal(isInterruptedTail(lines), false);
});
