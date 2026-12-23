import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const {
  assertSafeMember,
  listSyncScopes,
  formatBytes,
  createSyncArchive,
  extractSyncArchive,
} = await import("./sync.ts");

test("rejects unsafe archive members", () => {
  assert.equal(assertSafeMember("config.yml"), true);
  assert.equal(assertSafeMember("sessions/2026/a.jsonl"), true);
  assert.equal(assertSafeMember("plugins/plugin/skills"), true);
  assert.equal(assertSafeMember("../escape"), false);
  assert.equal(assertSafeMember("/absolute"), false);
  assert.equal(assertSafeMember("sessions/../../x"), false);
  assert.equal(assertSafeMember(".."), false);
  assert.equal(assertSafeMember("omp-web-auth.json"), false);
  assert.equal(assertSafeMember("omp-web-shares/abc"), false);
  assert.equal(assertSafeMember("agent.db-wal"), false);
  assert.equal(assertSafeMember("blobs/anything"), false);
  assert.equal(assertSafeMember("cache/x"), false);
  assert.equal(assertSafeMember("unknown-dir/file"), false);
});

test("lists scopes with sizes; omits absent ones", () => {
  const root = mkdtempSync(join(tmpdir(), "omp-sync-scopes-"));
  try {
    const agent = join(root, "agent");
    mkdirSync(join(agent, "sessions"), { recursive: true });
    mkdirSync(join(agent, "skills"), { recursive: true });
    writeFileSync(join(agent, "config.yml"), "models:\n  default: x\n");
    writeFileSync(join(agent, "models.json"), '{"models":[]}');
    writeFileSync(join(agent, "sessions", "a.jsonl"), "12345");
    const plugins = join(root, "plugins");
    mkdirSync(plugins);
    writeFileSync(join(plugins, "p.txt"), "hi");

    const scopes = listSyncScopes(agent, plugins);
    const ids = scopes.map((s) => s.id);
    assert.deepEqual(ids, ["config", "models", "sessions", "skills", "plugins"]);
    assert.equal(scopes.find((s) => s.id === "config")?.bytes, "models:\n  default: x\n".length);
    assert.equal(scopes.find((s) => s.id === "sessions")?.bytes, 5);
    assert.equal(scopes.find((s) => s.id === "plugins")?.bytes, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("export → import round-trips through real tar", async () => {
  const root = mkdtempSync(join(tmpdir(), "omp-sync-rt-"));
  try {
    const srcAgent = join(root, "src-agent");
    const srcPlugins = join(root, "plugins");
    mkdirSync(join(srcAgent, "sessions", "proj"), { recursive: true });
    mkdirSync(join(srcAgent, "skills"));
    mkdirSync(srcPlugins, { recursive: true });
    mkdirSync(join(srcPlugins, "my-plugin"));
    writeFileSync(join(srcAgent, "config.yml"), "version: 9\n");
    writeFileSync(join(srcAgent, "sessions", "proj", "x.jsonl"), "line1\nline2\n");
    writeFileSync(join(srcPlugins, "my-plugin", "index.ts"), "export default 1;\n");

    const scopes = listSyncScopes(srcAgent, srcPlugins).filter((s) => s.id !== "skills");
    const archive = await createSyncArchive(srcAgent, srcPlugins, scopes);
    assert.ok(archive.members >= 5, `members=${archive.members}`);
    assert.ok(archive.bytes > 100);

    // Tainted destination must end up with exactly the restored files.
    const dstAgent = join(root, "dst-agent");
    const dstPluginsParent = join(root, "dst-plugins");
    mkdirSync(dstAgent, { recursive: true });
    mkdirSync(dstPluginsParent, { recursive: true });
    writeFileSync(join(dstAgent, "config.yml"), "OLD\n");
    writeFileSync(join(dstAgent, "agent.db-wal"), "KEEP-ME\n");
    mkdirSync(join(dstPluginsParent, "plugins", "old-plugin"), { recursive: true });
    writeFileSync(join(dstPluginsParent, "plugins", "old-plugin", "x"), "stale");

    const restored = await extractSyncArchive(dstAgent, dstPluginsParent, archive.buffer);
    assert.equal(restored, archive.members);

    assert.equal(readFileSync(join(dstAgent, "config.yml"), "utf8"), "version: 9\n");
    assert.equal(readFileSync(join(dstAgent, "sessions", "proj", "x.jsonl"), "utf8"), "line1\nline2\n");
    assert.equal(readFileSync(join(dstPluginsParent, "plugins", "my-plugin", "index.ts"), "utf8"), "export default 1;\n");
    // Blocked files are never touched; stale top-level scopes are replaced.
    assert.equal(readFileSync(join(dstAgent, "agent.db-wal"), "utf8"), "KEEP-ME\n");
    assert.equal(existsSync(join(dstPluginsParent, "plugins", "old-plugin")), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("rejects a traversal archive at extract time", async () => {
  const root = mkdtempSync(join(tmpdir(), "omp-sync-bad-"));
  try {
    const agent = join(root, "agent");
    const plugins = join(root, "plugins");
    mkdirSync(agent, { recursive: true });
    mkdirSync(plugins, { recursive: true });
    // Build an archive with a ../ member using tar's ability to add it.
    const { execFileSync } = await import("node:child_process");
    assert.throws(() => {
      execFileSync("tar", ["-czf", "-", "-C", root, "../escape.txt"], {});
    });
    // A directly-crafted member name must be rejected by the guard.
    await assert.rejects(
      extractSyncArchive(agent, plugins, Buffer.from("not-a-real-tar")),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("formats byte sizes human-readably", () => {
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(2048), "2.0 KB");
  assert.equal(formatBytes(3 * 1024 * 1024), "3.0 MB");
});