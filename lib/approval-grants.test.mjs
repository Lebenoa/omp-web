import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { Database } from "bun:sqlite";

const { listApprovalGrants, revokeApprovalGrant, clearAllApprovalGrants, describeApprovalKey } = await import("./approval-grants.ts");

function tempAgentDir() {
  return mkdtempSync(join(tmpdir(), "approval-grants-test-"));
}

function seed(agentDir, rows) {
  const db = new Database(join(agentDir, "approval-cache.db"));
  db.run("CREATE TABLE IF NOT EXISTS grants (key TEXT PRIMARY KEY, tool TEXT NOT NULL, approved_at TEXT NOT NULL)");
  for (const [key, tool, at] of rows) {
    db.run("INSERT INTO grants (key, tool, approved_at) VALUES (?, ?, ?)", key, tool, at);
  }
  db.close();
}

test("returns no grants for a missing cache file", () => {
  const dir = tempAgentDir();
  assert.deepEqual(listApprovalGrants(dir), []);
  rmSync(dir, { recursive: true, force: true });
});

test("lists the SDK's stored grants newest first", () => {
  const dir = tempAgentDir();
  seed(dir, [
    ["write:/tmp/a", "write", "2026-01-01T00:00:00.000Z"],
    ["bash:shell", "bash", "2026-01-03T00:00:00.000Z"],
  ]);
  const grants = listApprovalGrants(dir);
  assert.equal(grants.length, 2);
  assert.equal(grants[0].key, "bash:shell");
  assert.equal(grants[0].tool, "bash");
  assert.equal(grants[1].key, "write:/tmp/a");
  rmSync(dir, { recursive: true, force: true });
});

test("revokes a single grant by key and reports absence", () => {
  const dir = tempAgentDir();
  seed(dir, [["read:/x", "read", "2026-01-01T00:00:00.000Z"]]);
  assert.equal(revokeApprovalGrant(dir, "read:/x"), true);
  assert.equal(revokeApprovalGrant(dir, "read:/x"), false);
  assert.deepEqual(listApprovalGrants(dir), []);
  rmSync(dir, { recursive: true, force: true });
});

test("clearAll removes every grant and tolerates a missing table", () => {
  const dir = tempAgentDir();
  seed(dir, [["write:/a", "write", "2026-01-01T00:00:00.000Z"], ["write:/b", "write", "2026-01-02T00:00:00.000Z"]]);
  clearAllApprovalGrants(dir);
  assert.deepEqual(listApprovalGrants(dir), []);

  const empty = tempAgentDir();
  clearAllApprovalGrants(empty);
  assert.deepEqual(listApprovalGrants(empty), []);
  rmSync(dir, { recursive: true, force: true });
  rmSync(empty, { recursive: true, force: true });
});

test("describes tier and subject from a grant key", () => {
  assert.deepEqual(describeApprovalKey("write:/tmp/a b"), { tier: "write", subject: "/tmp/a b" });
  assert.deepEqual(describeApprovalKey("no-separator"), { tier: "no-separator", subject: "no-separator" });
});