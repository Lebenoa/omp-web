import { NextResponse } from "next/server";
import { getAgentDir } from "@oh-my-pi/pi-coding-agent";
import { homedir } from "os";
import { join } from "path";
import { isApiRequestAllowed } from "@/lib/request-security";
import { listSyncScopes } from "@/lib/sync";

const PLUGIN_ROOT = join(homedir(), ".omp", "plugins");

// GET /api/sync/scopes  →  { scopes: [{ id, bytes }] }
export async function GET(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const scopes = listSyncScopes(getAgentDir(), PLUGIN_ROOT).map(({ id, bytes }) => ({ id, bytes }));
    return NextResponse.json({ scopes });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}