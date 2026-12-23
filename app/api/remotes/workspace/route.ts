import { NextResponse } from "next/server";
import { readFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { isApiRequestAllowed } from "@/lib/request-security";
import { parseSshConfigHosts } from "@/lib/remotes";
import { createRemoteMarker, remoteWorkspaceCwd } from "@/lib/remote-session";
import { mountRemoteWorkspace } from "@/lib/remote-mount";
import { allowFileRoot } from "@/lib/file-access";

// POST /api/remotes/workspace  body: { host, root, mode? }
// Creates the backing dirs for a remote workspace and returns the session cwd.
// mode "sshfs" (default) mounts the root; "exec" leaves the marker dir empty
// and the session gets SSH-forwarding tool overrides instead.
export async function POST(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const body = await req.json().catch(() => null) as { host?: unknown; root?: unknown; mode?: unknown } | null;
    const host = typeof body?.host === "string" ? body.host : "";
    const root = typeof body?.root === "string" ? body.root.trim() : "";
    const mode = body?.mode === "sshfs" ? "sshfs" : "exec";
    if (!host || !root) {
      return NextResponse.json({ error: "host and root are required" }, { status: 400 });
    }
    if (root.length > 4096) {
      return NextResponse.json({ error: "root is too long" }, { status: 400 });
    }
    const allowed = parseSshConfigHosts(readFileSync(join(homedir(), ".ssh", "config"), "utf-8")).map((h) => h.name);
    if (!allowed.includes(host)) {
      return NextResponse.json({ error: "Unknown ssh host" }, { status: 403 });
    }

    createRemoteMarker(host, root, mode);
    const cwd = remoteWorkspaceCwd(host, root, mode);
    allowFileRoot(cwd);

    if (mode === "sshfs") {
      try {
        await mountRemoteWorkspace({ host, root, mode });
      } catch (error) {
        return NextResponse.json({
          error: error instanceof Error ? error.message : String(error),
          code: "mount_failed",
          cwd,
        }, { status: 502 });
      }
    }
    return NextResponse.json({ cwd, mode });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}