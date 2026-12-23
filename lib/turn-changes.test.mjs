import assert from "node:assert/strict";
import test from "node:test";

const { groupTurnChanges } = await import("./turn-changes.ts");

function entry(partial) {
  return partial;
}

test("groups changed files per user turn, deduplicating paths", () => {
  const entries = [
    entry({ type: "message", id: "u1", message: { message: { role: "user" } } }),
    entry({
      type: "message",
      id: "a1",
      message: {
        role: "assistant",
        content: [
          { type: "toolCall", id: "c1", name: "edit", arguments: { filePath: "/p/a.ts", old_string: "x", new_string: "y" } },
          { type: "toolCall", id: "c2", name: "edit", arguments: { filePath: "/p/a.ts", old_string: "y", new_string: "z" } },
          { type: "toolCall", id: "c3", name: "write", arguments: { filePath: "/p/b.md", content: "hi" } },
        ],
      },
    }),
    entry({
      type: "message",
      id: "tr1",
      message: {
        role: "toolResult",
        toolCallId: "c1",
        content: [{ type: "toolResult", toolCallId: "c1", details: { changes: [{ tool: "bash", args: { path: "/p/out.txt" } }] } }],
      },
    }),
    entry({ type: "message", id: "u2", message: { message: { role: "user" } } }),
    entry({
      type: "message",
      id: "a2",
      message: { role: "assistant", content: [{ type: "toolCall", id: "c4", name: "write", arguments: { filePath: "/p/b.md", content: "v2" } }] },
    }),
  ];
  const turns = groupTurnChanges(entries);
  assert.equal(turns.length, 2);
  assert.equal(turns[0].turnEntryId, "u1");
  assert.deepEqual(turns[0].files.map((change) => change.path), ["/p/a.ts", "/p/b.md", "/p/out.txt"]);
  assert.equal(turns[1].turnEntryId, "u2");
  assert.deepEqual(turns[1].files.map((change) => change.path), ["/p/b.md"]);
});

test("ignores tool calls that do not change files", () => {
  const turns = groupTurnChanges([
    entry({ type: "message", id: "u1", message: { message: { role: "user" } } }),
    entry({
      type: "message",
      id: "a1",
      message: { role: "assistant", content: [{ type: "toolCall", id: "c1", name: "read", arguments: { path: "/p/a.ts" } }] },
    }),
  ]);
  assert.equal(turns.length, 1);
  assert.equal(turns[0].files.length, 0);
});

test("handles a transcript with no user turns", () => {
  assert.deepEqual(groupTurnChanges([]), []);
});