import { execFile, execFileSync } from "child_process";
import { cpSync, existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "fs";
import { tmpdir } from "os";
import { dirname, join, resolve, sep } from "path";
import { promisify } from "util";

/**
 * Portable snapshot/restore of omp-web's data and settings. Deliberately
 * manual sync: export a scoped tar.gz (config, models, sessions, skills,
 * plugins), carry it to another machine, import it back. The archive is
 * only parsed/created through the system tar, and every member name passes
 * an allow-list on restore so an archive can never write outside its roots.
 */

const execFileAsync = promisify(execFile);

export interface SyncScope {
  id: string;
  /** Files/dirs relative to `root`, passed to tar verbatim. */
  paths: string[];
  bytes: number;
}

/** Static string-keyed membership tables (style: Record, not Set). */
const RESTORE_BLOCKLIST: Record<string, true> = {
  "omp-web-auth.json": true,
  "omp-web-shares": true,
  "agent.db": true,
  "agent.db-shm": true,
  "agent.db-wal": true,
  blobs: true,
  cache: true,
  "codex-client-version.json": true,
};

/** Top-level member → destination directory key. */
const RESTORE_ROOTS: Record<string, "agent" | "plugins"> = {
  "config.yml": "agent",
  "models.yml": "agent",
  "models.yaml": "agent",
  "models.json": "agent",
  sessions: "agent",
  skills: "agent",
  plugins: "plugins",
};

function dirBytes(dir: string): number {
  let total = 0;
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) total += dirBytes(full);
      else if (entry.isFile()) total += statSync(full).size;
    }
  } catch {
    // unreadable/absent → 0
  }
  return total;
}

function fileBytes(path: string): number {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
}

/** Scopes available on this machine, with sizes. Paths are relative to one root. */
export function listSyncScopes(agentDir: string, pluginsDir: string): SyncScope[] {
  const out: SyncScope[] = [];

  const configPath = join(agentDir, "config.yml");
  out.push({
    id: "config",
    paths: ["config.yml"],
    bytes: existsSync(configPath) ? fileBytes(configPath) : 0,
  });

  const modelNames = ["models.yml", "models.yaml", "models.json"].filter((f) => existsSync(join(agentDir, f)));
  out.push({
    id: "models",
    paths: modelNames,
    bytes: modelNames.reduce((sum, f) => sum + fileBytes(join(agentDir, f)), 0),
  });

  const sessionsDir = join(agentDir, "sessions");
  out.push({
    id: "sessions",
    paths: existsSync(sessionsDir) ? ["sessions"] : [],
    bytes: dirBytes(sessionsDir),
  });

  const skillsDir = join(agentDir, "skills");
  out.push({
    id: "skills",
    paths: existsSync(skillsDir) ? ["skills"] : [],
    bytes: dirBytes(skillsDir),
  });

  out.push({
    id: "plugins",
    paths: existsSync(pluginsDir) ? ["plugins"] : [],
    bytes: dirBytes(pluginsDir),
  });

  return out.filter((s) => s.paths.length > 0);
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function tarMembers(buffer: Buffer): string[] {
  const listing = execFileSync("tar", ["-tzf", "-"], {
    input: buffer,
    timeout: 30_000,
    maxBuffer: 64 * 1024 * 1024,
  }).toString("utf8");
  return listing.split("\n").filter(Boolean);
}

/** Creates a tar.gz of the chosen paths, each scope rooted at its own directory. */
export async function createSyncArchive(
  agentDir: string,
  pluginsDir: string,
  scopes: SyncScope[],
): Promise<{ buffer: Buffer; members: number; bytes: number }> {
  const args = ["--exclude=omp-web-auth.json", "--exclude=omp-web-shares", "--exclude=agent.db", "--exclude=agent.db-shm", "--exclude=agent.db-wal", "-czf", "-"];
  const agentPaths = scopes.filter((s) => s.id !== "plugins").flatMap((s) => s.paths);
  const plugins = scopes.find((s) => s.id === "plugins");
  let named = false;
  if (agentPaths.length > 0) {
    named = true;
    args.push("-C", agentDir, ...agentPaths);
  }
  if (plugins) {
    named = true;
    // Named `plugins` so members carry the plugins/ prefix; the archive
    // root is the parent of the plugins dir.
    args.push("-C", dirname(pluginsDir), "plugins");
  }
  if (!named) throw new Error("Select at least one scope");
  const { stdout } = await execFileAsync("tar", args, {
    // encoding: "buffer" keeps the gzip bytes raw — Bun's default utf8
    // conversion replaces non-UTF8 bytes and corrupts the archive.
    encoding: "buffer" as BufferEncoding,
    timeout: 60_000,
    maxBuffer: 1024 * 1024 * 1024,
  });
  const buffer: Buffer = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout);
  return { buffer, members: tarMembers(buffer).length, bytes: buffer.length };
}

/** Validates a member name: relative, inside a known root, not blocked. */
export function assertSafeMember(member: string): boolean {
  const normalized = member.replace(/\\/g, "/");
  if (normalized.startsWith("/") || normalized === ".." || normalized.startsWith("../") || normalized.includes("/../")) {
    return false;
  }
  const first = normalized.split("/")[0];
  if (RESTORE_BLOCKLIST[first]) return false;
  return RESTORE_ROOTS[first] !== undefined;
}

/** Lists an archive's members (tar -tzf) to validate before extracting. */
export async function listTarMembers(buffer: Buffer): Promise<string[]> {
  return tarMembers(buffer);
}

/**
 * Extracts a validated archive: agent-rooted members into the agent dir,
 * plugins/ into the parent of the plugins root (so it lands at
 * pluginsParent/plugins). Everything goes through an untar to a temp dir
 * first so a mid-archive failure cannot leave a half-written tree.
 */
export async function extractSyncArchive(
  agentDir: string,
  pluginsParent: string,
  buffer: Buffer,
): Promise<number> {
  const members = tarMembers(buffer);
  if (members.length === 0) throw new Error("Empty archive");
  for (const member of members) {
    if (!assertSafeMember(member)) {
      throw new Error(`Unsafe archive member: ${member}`);
    }
  }

  const tempDir = mkdtempSync(join(tmpdir(), "omp-sync-restore-"));
  mkdirSync(agentDir, { recursive: true });
  mkdirSync(pluginsParent, { recursive: true });
  try {
    execFileSync("tar", ["-xzf", "-", "-C", tempDir], {
      input: buffer,
      timeout: 120_000,
      maxBuffer: 1024 * 1024 * 1024,
    });
    for (const top of readdirSync(tempDir)) {
      if (RESTORE_BLOCKLIST[top]) continue;
      if (RESTORE_ROOTS[top] === undefined) continue;
      const destination = RESTORE_ROOTS[top] === "plugins" ? pluginsParent : agentDir;
      const source = join(tempDir, top);
      // Remove any previous copy of a top-level scope being replaced so
      // stale files from an older export do not linger.
      const target = join(destination, top);
      if (existsSync(target)) rmSync(target, { recursive: true, force: true });
      cpSync(source, target, { recursive: true });
    }
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
  return members.length;
}

/** Reads the agent-dir config.yml name so the UI can show a sync fingerprint. */
export function agentFingerprint(agentDir: string): string {
  try {
    return readFileSync(join(agentDir, "config.yml"), "utf8").split("\n").slice(0, 5).join("\n");
  } catch {
    return "";
  }
}

/** Joins a trusted relative member path onto a root, rejecting escapes. */
export function safeJoin(root: string, member: string): string {
  const resolved = resolve(root, member);
  if (!resolved.startsWith(resolve(root) + sep) && resolved !== resolve(root)) {
    throw new Error(`Path escapes root: ${member}`);
  }
  return resolved;
}