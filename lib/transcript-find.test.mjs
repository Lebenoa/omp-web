import { test } from "node:test";
import assert from "node:assert/strict";
import { findInTranscript, messageFindText } from "./transcript-find.ts";

const assistant = (content) => ({ role: "assistant", messageId: "a", content });
const userText = (text) => ({ role: "user", messageId: "u", content: text });

const transcript = [
  userText("Create a TodoList component"),
  assistant([
    { type: "thinking", thinking: "The list should sort by due date" },
    { type: "text", text: "I will add the sorting" },
    { type: "toolCall", toolCallId: "c1", toolName: "bash", input: "bun test components/TodoList.test.mjs" },
  ]),
  assistant([
    { type: "toolResult", toolCallId: "c1", content: "17 pass, 0 fail" },
    { type: "text", text: "Done — all tests green." },
  ]),
];
const entryIds = ["e0", "e1", "e2"];

test("finds user text case-insensitively", () => {
  // "TodoList" appears in the user prompt AND in the bash input of message 1.
  const hits = findInTranscript(transcript, entryIds, "todoList");
  assert.equal(hits.length, 2);
  assert.equal(hits[0].entryId, "e0");
  assert.equal(hits[0].idx, 0);
  assert.equal(hits[1].idx, 1);
});

test("matches inside thinking blocks", () => {
  const hits = findInTranscript(transcript, entryIds, "due date");
  assert.equal(hits.length, 1);
  assert.equal(hits[0].entryId, "e1");
});

test("matches a tool call by name or argument", () => {
  const byName = findInTranscript(transcript, entryIds, "bash");
  assert.deepEqual(byName.map((h) => h.entryId), ["e1"]);
  const byInput = findInTranscript(transcript, entryIds, "TodoList.test.mjs");
  assert.deepEqual(byInput.map((h) => h.entryId), ["e1"]);
});

test("matches tool results", () => {
  const hits = findInTranscript(transcript, entryIds, "17 pass");
  assert.deepEqual(hits.map((h) => h.entryId), ["e2"]);
});

test("a message counts once even with several occurrences", () => {
  // "sorted" appears twice inside the thinking block of message 1.
  const twice = findInTranscript(
    [assistant([{ type: "thinking", thinking: "sorted by date, then sorted by title" }])],
    ["x"],
    "sorted",
  );
  assert.equal(twice.length, 1);
  assert.equal(twice[0].entryId, "x");
});

test("no match returns an empty list", () => {
  assert.deepEqual(findInTranscript(transcript, entryIds, "nonexistent-xyz"), []);
});

test("empty or whitespace query returns nothing", () => {
  assert.deepEqual(findInTranscript(transcript, entryIds, ""), []);
  assert.deepEqual(findInTranscript(transcript, entryIds, "   "), []);
});

test("results stay in transcript order", () => {
  // "todo" matches the user prompt and the bash input; order must follow the
  // transcript even though the matched text spans roles.
  const hits = findInTranscript(transcript, entryIds, "todo");
  assert.deepEqual(
    hits.map((h) => h.idx),
    [0, 1],
  );
});

test("skips messages with no matching entry id (parallel-array guard)", () => {
  const hits = findInTranscript([transcript[0], transcript[1]], ["e0"], "sorting");
  assert.equal(hits.length, 0);
});

test("messageFindText joins all searchable block text", () => {
  const text = messageFindText(transcript[1]);
  assert.match(text, /sort by due date/);
  assert.match(text, /I will add the sorting/);
  assert.match(text, /bash/);
});

test("handles string user content and missing entry ids", () => {
  assert.deepEqual(findInTranscript([], [], "x"), []);
  assert.equal(findInTranscript([userText("plain string")], ["p"], "plain").length, 1);
});