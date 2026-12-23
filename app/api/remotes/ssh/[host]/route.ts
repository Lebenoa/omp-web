import { NextResponse } from "next/server";
import { execFile } from "child_process";
import { readFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { promisify } from "util";
import { isApiRequestAllowed } from "@/lib/request-security";
import { parseRemoteListing, parseSshConfigHosts, remoteListScript, remoteReadScript, shellCommandForRemote } from "@/lib/remotes";

const execFileAsync = promisify(execFile);
const REMOTE_READ_MAX_BYTES = 1024 * 1024;

async function sshRun(host: string, script: string): Promise<string> {
  // Route the script through `sh -c '…'` so the remote login shell (bash,
  // zsh, fish, nushell, …) only ever parses a single-quoted string.
  const { stdout } = await execFileAsync("ssh", [
    "-o", "BatchMode=yes",
    "-o", "ConnectTimeout=5",
    "-o", "StrictHostKeyChecking=accept-new",
    host,
    shellCommandForRemote(script),
  ], { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 });
  return stdout;
}

function hostAllowList(): string[] {
  try {
    return parseSshConfigHosts(readFileSync(join(homedir(), ".ssh", "config"), "utf-8")).map((h) => h.name);
  } catch {
    return [];
  }
}

// GET /api/remotes/ssh/<host>?mode=list&path=  →  { entries }
// GET /api/remotes/ssh/<host>?mode=read&path=  →  { content, size, truncated }
export async function GET(
  req: Request,
  { params }: { params: Promise<{ host: string }> },
) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const { host } = await params;
    if (!hostAllowList().includes(host)) {
      return NextResponse.json({ error: "Unknown ssh host" }, { status: 403 });
    }
    const url = new URL(req.url);
    const mode = url.searchParams.get("mode") ?? "list";
    const path = url.searchParams.get("path") || "~";

    if (mode === "read") {
      const out = await sshRun(host, remoteReadScript(path, REMOTE_READ_MAX_BYTES));
      return NextResponse.json({ content: out, size: out.length, truncated: out.length >= REMOTE_READ_MAX_BYTES });
    }
    if (mode === "list") {
      const out = await sshRun(host, remoteListScript(path));
      return NextResponse.json({ entries: parseRemoteListing(out) });
    }
    return NextResponse.json({ error: "Invalid mode" }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}