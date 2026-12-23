import { NextResponse } from "next/server";
import { execFile } from "child_process";
import { promisify } from "util";
import { isApiRequestAllowed } from "@/lib/request-security";
import { parseDockerContainers } from "@/lib/remotes";

const execFileAsync = promisify(execFile);

// GET /api/remotes/docker/containers  →  { containers: [{ id, name }] }
export async function GET(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const { stdout } = await execFileAsync("docker", ["container", "ls", "--format", "{{.ID}}\t{{.Names}}"], {
      timeout: 15_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    return NextResponse.json({ containers: parseDockerContainers(stdout) });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}