import { NextResponse } from "next/server";
import { getAgentDir } from "@oh-my-pi/pi-coding-agent";
import { homedir } from "os";
import { join } from "path";
import { isApiRequestAllowed } from "@/lib/request-security";
import { invalidateModelsCache } from "@/lib/models-cache";
import { invalidateOmpRuntime } from "@/lib/omp-runtime";
import { invalidateSessionListCache } from "@/lib/session-reader";
import { createSyncArchive, extractSyncArchive, listSyncScopes } from "@/lib/sync";

const PLUGIN_ROOT = join(homedir(), ".omp", "plugins");
const PLUGIN_DIR_PARENT = join(homedir(), ".omp");

export const maxDuration = 300;

// POST /api/sync/export  body: { scopes: string[] }  →  tar.gz stream
export async function POST(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const body = await req.json().catch(() => null) as { scopes?: unknown } | null;
    const wanted = Array.isArray(body?.scopes) ? body.scopes.filter((s): s is string => typeof s === "string") : [];
    const agentDir = getAgentDir();
    const chosen = listSyncScopes(agentDir, PLUGIN_ROOT).filter((s) => wanted.includes(s.id));
    if (chosen.length === 0) {
      return NextResponse.json({ error: "Select at least one scope" }, { status: 400 });
    }

    const archive = await createSyncArchive(agentDir, PLUGIN_ROOT, chosen);
    const stamp = new Date().toISOString().slice(0, 10);
    return new Response(new Uint8Array(archive.buffer), {
      headers: {
        "Content-Type": "application/gzip",
        "Content-Disposition": `attachment; filename="omp-web-sync-${stamp}.tar.gz"`,
        "X-Sync-Members": String(archive.members),
        "Content-Length": String(archive.bytes),
      },
    });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

// PUT /api/sync/import  body: raw gzip archive  →  { restored }
// Raw body, not multipart: Bun's formData parser drops large file fields
// (~10MB+), and session archives are routinely much bigger.
export async function PUT(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const contentType = req.headers.get("content-type") ?? "";
    if (!contentType.includes("application/gzip") && !contentType.includes("application/x-gzip")) {
      return NextResponse.json({ error: "Send the archive as application/gzip" }, { status: 400 });
    }
    const buffer = Buffer.from(await req.arrayBuffer());
    if (buffer.length === 0) {
      return NextResponse.json({ error: "Empty archive" }, { status: 400 });
    }

    const agentDir = getAgentDir();
    const restored = await extractSyncArchive(agentDir, PLUGIN_DIR_PARENT, buffer);

    // Restored data changed the live runtime: force fresh reads everywhere.
    invalidateOmpRuntime();
    invalidateModelsCache();
    invalidateSessionListCache();

    return NextResponse.json({ restored });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}