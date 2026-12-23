import assert from "node:assert/strict";
import test from "node:test";

const { aggregateSessionLines, mergeTotals, densitySeries } = await import("./usage-stats.ts");

const DAY = Date.UTC(2026, 11, 20, 10); // 2026-12-20T10:00Z

const LINES = [
  JSON.stringify({ type: "session", version: 3, id: "s1", timestamp: "2026-12-20T10:00:00.000Z" }),
  JSON.stringify({ type: "message", id: "u1", parentId: null, timestamp: DAY, message: { role: "user", content: "hi" } }),
  JSON.stringify({ type: "message", id: "a1", parentId: "u1", timestamp: DAY + 10000, message: { role: "assistant", content: [{ type: "toolCall", id: "c1", name: "edit", arguments: {} }] } }),
  JSON.stringify({ type: "message", id: "r1", parentId: "a1", timestamp: DAY + 20000, message: { role: "toolResult", toolCallId: "c1", toolName: "edit", content: [] } }),
  JSON.stringify({ type: "message", id: "a2", parentId: "r1", timestamp: DAY + 30000, message: { role: "assistant", content: [{ type: "text", text: "done" }] } }),
  JSON.stringify({ type: "message", id: "u2", parentId: "a2", timestamp: DAY + 100000, message: { message: { role: "user" }, content: "next" } }),
  "not json",
];

test("aggregates roles, tool calls and activity", () => {
  const { totals, days, tools } = aggregateSessionLines(LINES);
  assert.equal(totals.userMessages, 2);
  assert.equal(totals.assistantMessages, 2);
  assert.equal(totals.toolCalls, 1);
  assert.equal(totals.toolResults, 1);
  assert.equal(totals.distinctTools, 1);
  assert.deepEqual([...tools], ["edit"]);
  assert.equal(totals.firstActivityAt, new Date(DAY).toISOString());
  assert.equal(totals.lastActivityAt, new Date(DAY + 100000).toISOString());
  // Two user messages on the same UTC day.
  assert.equal(days.size, 1);
  assert.equal(days.get(Object.keys(Object.fromEntries(days))[0]), 2);
});

test("mergeTotals combines store-wide and densitySeries zero-fills", () => {
  const a = aggregateSessionLines(LINES);
  const b = aggregateSessionLines([JSON.stringify({
    type: "message", id: "x", timestamp: DAY,
    message: { role: "assistant", content: [{ type: "toolCall", id: "c9", name: "bash", arguments: {} }] },
  })]);
  const merged = mergeTotals(a, b);
  assert.equal(merged.totals.toolCalls, 2);
  assert.equal(merged.totals.distinctTools, 2);
  const series = densitySeries(merged.days, 3, Date.parse("2026-12-21T12:00:00Z"));
  assert.equal(series.length, 3);
  assert.equal(series[0].day, "2026-12-19");
  assert.equal(series[2].day, "2026-12-21");
  assert.ok(series[1].messages > 0); // both fixtures land on 2026-12-20
});