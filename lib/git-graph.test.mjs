import assert from "node:assert/strict";
import test from "node:test";

const { parseGitLog, parseForEachRef, layoutGitGraph } = await import("./git-graph.ts");

function commit(oid, parents, subject) {
  return { oid, parents, author: "Tester", date: 1700000000, subject };
}

test("parses git log NUL records", () => {
  const out = [
    "abc123\x00ef1234\x00Alice\x001700000000\x00First commit",
    "def456\x00\x00Ghost <g@x>\x001700000000\x00Second line",
    "",
  ].join("\n");
  const commits = parseGitLog(out);
  assert.equal(commits.length, 2);
  assert.deepEqual(commits[0], {
    oid: "abc123",
    parents: ["ef1234"],
    author: "Alice",
    date: 1700000000,
    subject: "First commit",
  });
  assert.deepEqual(commits[1].parents, []);
  assert.equal(commits[1].author, "Ghost <g@x>");
  assert.equal(commits[1].subject, "Second line");
});

test("parseForEachRef maps tips to shortest-first names", () => {
  const map = parseForEachRef("abc123\x1fmain\nabc123\x1forigin/main\ndef456\x1ffeature/x\n");
  assert.deepEqual([...map.keys()].sort(), ["abc123", "def456"]);
  assert.deepEqual(map.get("abc123"), ["main", "origin/main"]);
});

test("lays out a linear history on one lane", () => {
  const commits = [commit("c", ["b"], "c"), commit("b", ["a"], "b"), commit("a", [], "a")];
  const rows = layoutGitGraph(commits, new Map());
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => r.lane), [0, 0, 0]);
  assert.equal(rows[0].edges[0].oid, "b");
  assert.equal(rows[0].edges[0].lane, 0);
});

test("merges two branches onto the mainline without lane collisions", () => {
  // main: m1 <- m0 ; side: s1 <- s0 ; merge: m1 + s1 -> m2
  const commits = [
    commit("m2", ["m1", "s1"], "merge"),
    commit("s1", ["s0"], "side work"),
    commit("m1", ["m0"], "main work"),
    commit("s0", [], "side base"),
    commit("m0", [], "root"),
  ];
  const rows = layoutGitGraph(commits, new Map());
  const lanes = rows.map((r) => r.lane);
  // Two branches are open at once somewhere above the merge.
  assert.ok(Math.max(...lanes) >= 1, `expected a second lane, got ${lanes}`);
  const merge = rows.find((r) => r.subject === "merge");
  assert.equal(merge.edges.length, 2);
  const edgeLanes = merge.edges.map((e) => e.lane);
  assert.notEqual(edgeLanes[0], edgeLanes[1], "merge parents must sit on different lanes");
});

test("annotates refs and keeps parent rows consistent", () => {
  const commits = [commit("tip", ["mid"], "tip"), commit("mid", ["root"], "mid"), commit("root", [], "root")];
  const rows = layoutGitGraph(commits, new Map([["mid", ["origin/main"]]]));
  const mid = rows.find((r) => r.oid === "mid");
  assert.deepEqual(mid.refs, ["origin/main"]);
  const tipEdge = rows[0].edges[0];
  assert.equal(tipEdge.row, 1);
  assert.equal(tipEdge.lane, rows[1].lane);
});