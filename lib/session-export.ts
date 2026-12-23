import { execFile } from "child_process";
import { existsSync } from "fs";
import { dirname, join } from "path";
import { promisify } from "util";
import { fileURLToPath, pathToFileURL } from "url";
import { getRpcSession, getFinalRpcSessionId } from "./rpc-manager";
import { resolveSessionPath } from "./session-reader";

const execFileAsync = promisify(execFile);

export const runtime = "nodejs";

type ExportHtmlModule = {
  exportFromFile: (inputPath: string, outputPath: string) => Promise<string>;
};

async function getOmpPackageDir(): Promise<string | null> {
  try {
    // `getPackageDir` returns undefined inside `bun --compile` binaries, where
    // omp's package assets are not on disk at all.
    const { getPackageDir } = await import("@oh-my-pi/pi-coding-agent/config");
    return getPackageDir() ?? null;
  } catch {
    return null;
  }
}

async function getOmpCliPath(): Promise<string | null> {
  const candidates = new Set<string>();
  const packageDir = await getOmpPackageDir();

  if (packageDir) {
    candidates.add(join(packageDir, "dist", "cli.js"));
  }

  try {
    const resolver = (import.meta as ImportMeta & {
      resolve?: (specifier: string) => string | Promise<string>;
    }).resolve;
    if (typeof resolver === "function") {
      const indexUrl = await resolver("@oh-my-pi/pi-coding-agent");
      candidates.add(join(dirname(fileURLToPath(indexUrl)), "cli.js"));
    }
  } catch {
    // Next.js production bundles can strip import.meta.resolve.
  }

  candidates.add(
    join(
      process.cwd(),
      "node_modules",
      "@oh-my-pi",
      "pi-coding-agent",
      "dist",
      "cli.js"
    )
  );

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/** Exports a session .jsonl to a standalone HTML file (omp's own exporter). */
export async function exportSession(filePath: string, outputPath: string): Promise<void> {
  const cliPath = await getOmpCliPath();
  if (cliPath) {
    await execFileAsync(process.execPath, [cliPath, "--export", filePath, outputPath], {
      cwd: process.cwd(),
      timeout: 30_000,
      env: {
        ...process.env,
        PI_OFFLINE: "1",
        PI_SKIP_VERSION_CHECK: "1",
      },
      maxBuffer: 1024 * 1024,
    });
    return;
  }

  const packageDir = await getOmpPackageDir();
  if (!packageDir) throw new Error("pi CLI not found");

  const exporterUrl = pathToFileURL(join(packageDir, "dist", "core", "export-html", "index.js")).href;
  const { exportFromFile } = (await import(exporterUrl)) as ExportHtmlModule;
  await exportFromFile(filePath, outputPath);
}

/**
 * Resolves a session id (runtime-id aware) to its canonical jsonl path, or
 * null when the session doesn't exist. Mirrors the export route's lookup so
 * shares snapshot the same canonical transcript.
 */
export async function resolveExportTarget(id: string): Promise<string | null> {
  const canonicalId = getRpcSession(id)?.sessionId ?? getFinalRpcSessionId(id)
    ?? (id.startsWith("runtime:") ? undefined : id);
  if (!canonicalId) return null;
  const filePath = await resolveSessionPath(canonicalId);
  return filePath || null;
}