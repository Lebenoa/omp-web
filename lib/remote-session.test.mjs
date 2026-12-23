import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.PI_CODING_AGENT_DIR = mkdtempSync(join(tmpdir(), "remotesession-"));
const {
  createRemoteMarker,
  readRemoteMarker,
  isRemoteWorkspacePath,
  mapToRemotePath,
  remoteMarkerDir,
  remoteMountpointDir,
  remoteWorkspaceName,
} = await import("./remote-session.ts");
const { mountArgs, absoluteRootForHome } = await import("./remote-mount.ts");

test("marker round-trip persists host, root and mode", () => {
  const marker = createRemoteMarker("local-ls", "~/projects", "sshfs");
  const meta = readRemoteMarker(marker);
  assert.deepEqual(meta, { host: "local-ls", root: "~/projects", mode: "sshfs" });
  const metaFile = JSON.parse(readFileSync(join(marker, ".omp-remote.json"), "utf8"));
  assert.equal(metaFile.mode, "sshfs");
  // sshfs mode also created the mountpoint dir.
  assert.equal(remoteMountpointDir("local-ls", "~/projects") !== marker, true);
});

test("meta resolves from the mountpoint cwd too", () => {
  createRemoteMarker("local-ls", "/srv/app", "sshfs");
  const mountpoint = remoteMountpointDir("local-ls", "/srv/app");
  const meta = readRemoteMarker(mountpoint);
  assert.deepEqual(meta, { host: "local-ls", root: "/srv/app", mode: "sshfs" });
});

test("exec is the default mode and legacy markers read as exec", () => {
  const marker = createRemoteMarker("local-ls", "/srv/legacy");
  assert.equal(readRemoteMarker(marker)?.mode, "exec");
  // A marker without the mode field (pre-mode format) reads as exec.
  writeFileSync(join(marker, ".omp-remote.json"), JSON.stringify({ host: "local-ls", root: "/srv/legacy" }));
  assert.equal(readRemoteMarker(marker)?.mode, "exec");
});

test("path classification only accepts the two remote trees", () => {
  const marker = createRemoteMarker("local-ls", "~/projects");
  assert.equal(isRemoteWorkspacePath(marker), true);
  assert.equal(isRemoteWorkspacePath(remoteMountpointDir("local-ls", "~/projects")), true);
  const plain = mkdtempSync(join(tmpdir(), "plain-"));
  assert.equal(isRemoteWorkspacePath(plain), false);
});

test("maps marker-rooted local paths to the remote root", () => {
  const marker = createRemoteMarker("local-ls", "~/projects");
  const meta = readRemoteMarker(marker);
  assert.ok(meta);
  assert.equal(mapToRemotePath(marker, meta, `${marker}/src/app.ts`), "~/projects/src/app.ts");
  assert.equal(mapToRemotePath(marker, meta, `${marker}/`), "~/projects");
  // Paths outside the workspace pass through untouched (absolute remote paths).
  assert.equal(mapToRemotePath(marker, meta, "/etc/hosts"), "/etc/hosts");
});

test("names are stable per host+root and deterministic", () => {
  assert.equal(remoteWorkspaceName("local-ls", "~/projects"), remoteWorkspaceName("local-ls", "~/projects"));
  assert.notEqual(remoteWorkspaceName("local-ls", "~/projects"), remoteWorkspaceName("other", "~/projects"));
  assert.equal(remoteMarkerDir("x", "/a") !== remoteMountpointDir("x", "/a"), true);
});

test("sshfs mount args pin reconnect and a single-user mount", () => {
  const args = mountArgs("local-ls", "~/p", "/mnt/omp-remote/x");
  assert.deepEqual(args.slice(0, 2), ["sshfs", "-o"]);
  assert.ok(args.includes("reconnect"));
  assert.ok(args.includes("ServerAliveInterval=15"));
  assert.ok(args.includes("auto_unmount"));
  assert.ok(args.includes("local-ls:~/p"));
  assert.equal(args[args.length - 1], "/mnt/omp-remote/x");
});

rmSync(process.env.PI_CODING_AGENT_DIR, { recursive: true, force: true });
test("absoluteRootForHome resolves tilde roots", () => {
  assert.equal(absoluteRootForHome("~", "/home/u"), "/home/u");
  assert.equal(absoluteRootForHome("~/p", "/home/u"), "/home/u/p");
  assert.equal(absoluteRootForHome("/srv/x", "/home/u"), "/srv/x");
});
