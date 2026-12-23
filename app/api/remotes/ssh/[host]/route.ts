import { NextResponse } from "next/server";
import { execFile } from "child_process";
import { readFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { promisify } from "util";
import { isApiRequestAllowed } from "@/lib/request-security";
import { parseRemoteListing, parseSshConfigHosts, shellQuote } from "@/lib/remotes";

const execFileAsync = promisify(execFile);
const REMOTE_READ_MAX_BYTES = 1024 * 1024;

async function sshRun(host: string, command: string): Promise<string> {
  const { stdout } = await execFileAsync("ssh", [
    "-o", "BatchMode=yes",
    "-o", "ConnectTimeout=5",
    "-o", "StrictHostKeyChecking=accept-new",
    host,
    command,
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
      const out = await sshRun(host, `dd if=${shellQuote(path)} bs=1 count=${REMOTE_READ_MAX_BYTES} 2>/dev/null`);
      return NextResponse.json({ content: out, size: out.length, truncated: out.length >= REMOTE_READ_MAX_BYTES });
    }
    if (mode === "list") {
      const out = await sshRun(host, `find ${shellQuote(path)} -mindepth 1 -maxdepth 1 -printf '%y\\t%f\\t%s\\n' 2>/dev/null | head -500`);
      return NextResponse.json({ entries: parseRemoteListing(out) });
    }
    return NextResponse.json({ error: "Invalid mode" }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}