import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The store reads getAgentDir() from the omp package — swap the module's file
// path resolution via env is not supported, so test the pure filter through
// the exported route logic by pointing PI_CODING_AGENT_DIR at a fixture.
process.env.PI_CODING_AGENT_DIR = mkdtempSync(join(tmpdir(), "notices-"));
const { activeNotices, noticesFilePath } = await import("./notice-store.ts");
const { writeFileSync: write } = await import("node:fs");

test("filters by window and validates shape", () => {
  try {
    write(noticesFilePath(), JSON.stringify([
      { id: "a", severity: "warning", title: "Maintenance", message: "at 02:00", since: "2000-01-01T00:00:00Z", until: "2100-01-01T00:00:00Z" },
      { id: "b", severity: "info", title: "Future", message: "later", since: "2100-01-01T00:00:00Z" },
      { id: "c", severity: "info", title: "Gone", message: "past", until: "2000-01-01T00:00:00Z" },
      { id: 42, severity: "info", title: "Broken", message: "x" },
      { id: "d", severity: "bogus", title: "Bad severity", message: "x" },
    ]));
    const active = activeNotices(Date.parse("2026-06-01T00:00:00Z"));
    assert.deepEqual(active.map((notice) => notice.id), ["a"]);
  } finally {
    rmSync(process.env.PI_CODING_AGENT_DIR, { recursive: true, force: true });
  }
});

test("a missing file yields no notices", () => {
  rmSync(noticesFilePath(), { force: true });
  assert.deepEqual(activeNotices(), []);
});
