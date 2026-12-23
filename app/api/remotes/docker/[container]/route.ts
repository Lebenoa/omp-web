import { NextResponse } from "next/server";
import { execFile } from "child_process";
import { promisify } from "util";
import { isApiRequestAllowed } from "@/lib/request-security";
import { parseRemoteListing, shellQuote } from "@/lib/remotes";

const execFileAsync = promisify(execFile);
const REMOTE_READ_MAX_BYTES = 1024 * 1024;

// GET /api/remotes/docker/<container>?mode=list&path=  →  { entries }
// GET /api/remotes/docker/<container>?mode=read&path=  →  { content, size, truncated }
export async function GET(
  req: Request,
  { params }: { params: Promise<{ container: string }> },
) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const { container } = await params;
    const url = new URL(req.url);
    const mode = url.searchParams.get("mode") ?? "list";
    const path = url.searchParams.get("path") || "/";

    const run = async (inner: string) => {
      const { stdout } = await execFileAsync(
        "docker",
        ["exec", container, "sh", "-c", inner],
        { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 },
      );
      return stdout;
    };

    if (mode === "read") {
      const out = await run(`dd if=${shellQuote(path)} bs=1 count=${REMOTE_READ_MAX_BYTES} 2>/dev/null`);
      return NextResponse.json({ content: out, size: out.length, truncated: out.length >= REMOTE_READ_MAX_BYTES });
    }
    if (mode === "list") {
      const out = await run(`find ${shellQuote(path)} -mindepth 1 -maxdepth 1 -printf '%y\\t%f\\t%s\\n' 2>/dev/null | head -500`);
      return NextResponse.json({ entries: parseRemoteListing(out) });
    }
    return NextResponse.json({ error: "Invalid mode" }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}