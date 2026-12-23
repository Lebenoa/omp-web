import assert from "node:assert/strict";
import test from "node:test";

const { parseApprovalAnswer } = await import("./approval-answers.ts");

test("parses plain answers", () => {
  assert.equal(parseApprovalAnswer("once"), "once");
  assert.equal(parseApprovalAnswer("session"), "session");
  assert.equal(parseApprovalAnswer("deny"), "deny");
});

test("parses grant answers", () => {
  assert.deepEqual(parseApprovalAnswer('{"grant":"tool","always":true}'), { grant: "tool", always: true });
  assert.deepEqual(parseApprovalAnswer('{"grant":"scope","always":false}'), { grant: "scope", always: false });
});

test("fails closed on anything else", () => {
  assert.equal(parseApprovalAnswer(""), "deny");
  assert.equal(parseApprovalAnswer("maybe"), "deny");
  assert.equal(parseApprovalAnswer("{not json"), "deny");
});