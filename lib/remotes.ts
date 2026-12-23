/**
 * Remote workspace discovery and browsing: SSH hosts from ~/.ssh/config,
 * Docker contexts and containers. All exec parsers are pure so they are
 * unit-testable without any reachable remote.
 */

export interface SshHost {
  /** `Host` token from ~/.ssh/config, as the user types it. */
  name: string;
  /** The resolved `HostName` (falls back to the name itself). */
  hostName: string;
  /** `User` override, if any. */
  user: string | null;
}

export interface RemoteEntry {
  name: string;
  isDir: boolean;
  size: number | null;
}

/** Parses an OpenSSH config file into its concrete Host blocks. */
export function parseSshConfigHosts(configText: string): SshHost[] {
  const hosts: SshHost[] = [];
  let current: { name: string; hostName: string | null; user: string | null } | null = null;

  const flush = () => {
    if (current) {
      hosts.push({
        name: current.name,
        hostName: current.hostName ?? current.name,
        user: current.user,
      });
      current = null;
    }
  };

  for (const rawLine of configText.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^([A-Za-z0-9]+)\s+(.+)$/.exec(line);
    if (!match) continue;
    const key = match[1].toLowerCase();
    const value = match[2].trim();
    if (key === "host") {
      // Only concrete (non-wildcard) hosts are switchable destinations.
      if (!value.includes("*") && !value.includes("?")) {
        flush();
        current = { name: value, hostName: null, user: null };
      } else {
        flush();
      }
    } else if (current) {
      if (key === "hostname" && !current.hostName) current.hostName = value;
      else if (key === "user" && !current.user) current.user = value;
    }
  }
  flush();
  return hosts;
}

/** Parses `docker context ls` plain output into context names (+ current marker). */
export function parseDockerContexts(output: string): Array<{ name: string; current: boolean }> {
  const contexts: Array<{ name: string; current: boolean }> = [];
  for (const line of output.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("NAME")) continue;
    const tokens = trimmed.split(/\s+/);
    const name = tokens[0];
    if (!name) continue;
    // docker prints the current marker as the second token: `default *   …`.
    contexts.push({ name, current: tokens[1] === "*" });
  }
  return contexts;
}

/** Parses `docker container ls --format` records into container ids/names. */
export function parseDockerContainers(output: string): Array<{ id: string; name: string }> {
  const containers: Array<{ id: string; name: string }> = [];
  for (const line of output.split("\n")) {
    const [id, name] = line.split("\t");
    if (id && name) containers.push({ id, name });
  }
  return containers;
}

/**
 * Parses the browser listing format used by the API:
 * `find <path> -mindepth 1 -maxdepth 1 -printf '%y\t%f\t%s\n'` →
 * `d\tdirname\t0` / `f\tfile.txt\t1234`.
 */
export function parseRemoteListing(output: string): RemoteEntry[] {
  const entries: RemoteEntry[] = [];
  for (const line of output.split("\n")) {
    const [kind, name, sizeField] = line.split("\t");
    if (kind !== "d" && kind !== "f") continue;
    if (!name) continue;
    const size = sizeField === undefined ? null : Number(sizeField);
    entries.push({
      name,
      isDir: kind === "d",
      size: Number.isFinite(size) ? size : null,
    });
  }
  return entries.sort((a, b) => Number(b.isDir) - Number(a.isDir) || (a.name < b.name ? -1 : 1));
}

/** Path escaping for remote shell commands: single-quote with '\'' breaks. */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}