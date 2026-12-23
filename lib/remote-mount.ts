import { existsSync, mkdirSync } from "fs";
import { join } from "path";
import { getAgentDir } from "@oh-my-pi/pi-coding-agent";
import { remoteWorkspaceName, type RemoteWorkspaceMeta } from "./remote-session";

/**
 * sshfs-backed remote workspaces: the remote root is mounted at
 * `<agentDir>/remote-mounts/<name>/` (single-user mount — no sudo or
 * allow_other needed) so the runtime and every builtin tool see it as a real
 * local path. Mounts are idempotent: sessions remount lazily on access.
 */

export function remoteMountpoint(host: string, root: string): string {
  return join(getAgentDir(), "remote-mounts", remoteWorkspaceName(host, root));
}

/** The sshfs argv; pure for tests. */
export function mountArgs(host: string, root: string, mountpoint: string): string[] {
  return [
    "sshfs",
    "-o", "BatchMode=yes",
    "-o", "ConnectTimeout=10",
    "-o", "reconnect",
    "-o", "ServerAliveInterval=15",
    "-o", "ServerAliveCountMax=3",
    "-o", "auto_unmount",
    `${host}:${root}`,
    mountpoint,
  ];
}

/** True when the sshfs binary is on PATH. */
export async function sshfsAvailable(): Promise<boolean> {
  const proc = Bun.spawn({ cmd: ["sh", "-c", "command -v sshfs"], stdout: "pipe", stderr: "ignore" });
  const code = await proc.exited;
  return code === 0;
}

/** True when `mountpoint` is currently a live mount. */
export async function isRemoteMounted(mountpoint: string): Promise<boolean> {
  if (!existsSync(mountpoint)) return false;
  const proc = Bun.spawn({ cmd: ["mountpoint", "-q", mountpoint], stdout: "ignore", stderr: "ignore" });
  const code = await proc.exited;
  return code === 0;
}

/**
 * sshfs needs an absolute source path: its sftp subsystem does not expand `~`
 * reliably in every server configuration. `~` / `~/…` are resolved against the
 * remote home first (exec mode keeps the raw root — /bin/sh handles `~`).
 */
export function absoluteRootForHome(root: string, home: string): string {
  if (root !== "~" && !root.startsWith("~/")) return root;
  return root === "~" ? home : `${home}${root.slice(1)}`;
}

export async function resolveRemoteAbsoluteRoot(host: string, root: string): Promise<string> {
  if (root !== "~" && !root.startsWith("~/")) return root;
  const proc = Bun.spawn({
    cmd: ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=5", "-o", "StrictHostKeyChecking=accept-new", host, "sh -c 'echo $HOME'"],
    stdout: "pipe",
    stderr: "ignore",
  });
  const home = (await new Response(proc.stdout).text()).trim();
  if (!home.startsWith("/")) throw new Error(`cannot determine the remote home for ${host}`);
  return absoluteRootForHome(root, home);
}

/** Mounts host:root at the deterministic mountpoint; no-op when already mounted. */
export async function mountRemoteWorkspace(meta: RemoteWorkspaceMeta): Promise<string> {
  const mountpoint = remoteMountpoint(meta.host, meta.root);
  if (await isRemoteMounted(mountpoint)) return mountpoint;
  if (!(await sshfsAvailable())) {
    throw new Error("sshfs is not installed (pacman -S sshfs) — open the workspace in remote-exec mode instead");
  }
  const absoluteRoot = await resolveRemoteAbsoluteRoot(meta.host, meta.root);
  mkdirSync(mountpoint, { recursive: true });
  const proc = Bun.spawn({ cmd: mountArgs(meta.host, absoluteRoot, mountpoint), stdout: "pipe", stderr: "pipe" });
  const [code, stderr] = await Promise.all([proc.exited, readAll(proc.stderr)]);
  if (code !== 0) {
    throw new Error(`sshfs mount failed (${code}): ${stderr.trim()}`);
  }
  return mountpoint;
}

/** Unmounts; safe to call on an unmounted or missing mountpoint. */
export async function unmountRemoteWorkspace(host: string, root: string): Promise<void> {
  const mountpoint = remoteMountpoint(host, root);
  if (!(await isRemoteMounted(mountpoint))) return;
  const proc = Bun.spawn({ cmd: ["fusermount3", "-u", mountpoint], stdout: "ignore", stderr: "ignore" });
  await proc.exited;
}

async function readAll(stream: ReadableStream<Uint8Array> | null): Promise<string> {
  if (!stream) return "";
  const reader = stream.getReader();
  let out = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) out += Buffer.from(value).toString("utf8");
  }
  return out;
}

