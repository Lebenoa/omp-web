import { NextResponse } from "next/server";
import { execFile } from "child_process";
import { readFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { promisify } from "util";
import { isApiRequestAllowed } from "@/lib/request-security";
import { parseDockerContexts, parseSshConfigHosts } from "@/lib/remotes";

const execFileAsync = promisify(execFile);

async function dockerRun(args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("docker", args, { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 });
  return stdout;
}

// GET /api/remotes  →  { sshHosts, dockerContexts }
export async function GET(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    let sshHosts: Array<{ name: string; hostName: string; user: string | null }> = [];
    try {
      sshHosts = parseSshConfigHosts(readFileSync(join(homedir(), ".ssh", "config"), "utf-8"))
        .map(({ name, hostName, user }) => ({ name, hostName, user }));
    } catch {
      // no ssh config — omit the section
    }
    let dockerContexts: Array<{ name: string; current: boolean }> = [];
    try {
      dockerContexts = parseDockerContexts(await dockerRun(["context", "ls"]));
    } catch {
      // docker unavailable — omit the section
    }
    return NextResponse.json({ sshHosts, dockerContexts });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}