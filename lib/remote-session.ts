import { createHash } from "crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { basename, dirname, join } from "path";
import { getAgentDir } from "@oh-my-pi/pi-coding-agent";

/**
 * Remote workspaces: a session's PROJECT directory lives on an SSH host. Two
 * backing modes share one deterministic name per host+root:
 *
 *   remote-workspaces/<name>   marker dir — meta + exec-mode cwd
 *   remote-mounts/<name>       sshfs mountpoint for the remote root
 *
 * Sessions run with cwd = marker (exec mode) or mountpoint (sshfs mode). The
 * meta file lives in the marker dir, which is never covered by a mount, so it
 * is always readable — including for a cwd that points at the mountpoint.
 */

export interface RemoteWorkspaceMeta {
  host: string;
  root: string;
  /**
   * "sshfs": cwd is the mountpoint of the remote root — the whole runtime
   * (every builtin tool, file explorer, viewers) sees the remote tree as a
   * real local path; bash runs locally against the mount.
   * "exec": cwd is the marker dir and the session's core file/bash tools are
   * replaced with SSH-forwarding implementations that run on the remote.
   */
  mode: "sshfs" | "exec";
}

const META_FILE = ".omp-remote.json";
const VALID_HOST = /^[A-Za-z0-9._-]+$/;

export function remoteWorkspaceName(host: string, root: string): string {
  const digest = createHash("sha1").update(`${host}\u0000${root}`).digest("hex").slice(0, 16);
  return `${host}__${digest}`;
}

export function remoteMarkerDir(host: string, root: string): string {
  return join(getAgentDir(), "remote-workspaces", remoteWorkspaceName(host, root));
}

export function remoteMountpointDir(host: string, root: string): string {
  return join(getAgentDir(), "remote-mounts", remoteWorkspaceName(host, root));
}

export function remoteMetaFilePath(markerDir: string): string {
  return join(markerDir, META_FILE);
}

/** Converts a host+root pair into its cwd (marker for exec, mountpoint for sshfs). */
export function remoteWorkspaceCwd(host: string, root: string, mode: "sshfs" | "exec"): string {
  return mode === "sshfs" ? remoteMountpointDir(host, root) : remoteMarkerDir(host, root);
}

/** Creates the marker dir (with meta) and, for sshfs, the (empty) mountpoint dir. */
export function createRemoteMarker(host: string, root: string, mode: "sshfs" | "exec" = "exec"): string {
  const dir = remoteMarkerDir(host, root);
  mkdirSync(dir, { recursive: true });
  const meta: RemoteWorkspaceMeta = { host, root, mode };
  writeFileSync(join(dir, META_FILE), JSON.stringify(meta, null, 2), "utf8");
  if (mode === "sshfs") mkdirSync(remoteMountpointDir(host, root), { recursive: true });
  return dir;
}

/**
 * Reads a marker's meta from a cwd that may be either the marker dir or the
 * mountpoint dir; null when the dir is not a remote workspace.
 */
export function readRemoteMarker(cwdOrMarker: string): RemoteWorkspaceMeta | null {
  const agentDir = getAgentDir();
  const ownMeta = join(agentDir, "remote-workspaces", basename(cwdOrMarker), META_FILE);
  const candidates = [join(cwdOrMarker, META_FILE), ownMeta];
  for (const metaFile of candidates) {
    const meta = readMetaFile(metaFile);
    if (meta) return meta;
  }
  return null;
}

/** True when the dir name sits under either remote tree. */
export function isRemoteWorkspacePath(cwd: string): boolean {
  const tree = basename(dirname(cwd));
  return tree === "remote-workspaces" || tree === "remote-mounts";
}

function readMetaFile(metaFile: string): RemoteWorkspaceMeta | null {
  if (!existsSync(metaFile)) return null;
  try {
    const raw = JSON.parse(readFileSync(metaFile, "utf8")) as unknown;
    if (!raw || typeof raw !== "object") return null;
    const record = raw as Record<string, unknown>;
    if (typeof record.host !== "string" || !VALID_HOST.test(record.host)) return null;
    if (typeof record.root !== "string" || record.root.length === 0) return null;
    const mode = record.mode === "sshfs" ? "sshfs" : "exec";
    return { host: record.host, root: record.root, mode };
  } catch {
    return null;
  }
}

/**
 * Maps a local (marker/mountpoint-rooted) path to the remote host's path,
 * verbatim otherwise. Paths outside the workspace are forwarded as-is, so
 * tools still reach absolute paths like /etc/hosts on the remote.
 */
export function mapToRemotePath(workspaceBase: string, meta: RemoteWorkspaceMeta, localPath: string): string {
  const base = workspaceBase.endsWith("/") ? workspaceBase : `${workspaceBase}/`;
  if (localPath.startsWith(base)) {
    const rest = localPath.slice(base.length);
    const root = meta.root.endsWith("/") ? meta.root.slice(0, -1) : meta.root;
    return rest.length === 0 ? root : `${root}/${rest}`;
  }
  return localPath;
}