import { NextResponse } from "next/server";
import { isApiRequestAllowed } from "@/lib/request-security";
import { getRpcSession } from "@/lib/rpc-manager";
import { resolve } from "path";

// POST /api/turns/rewind  body: { sessionId, turnEntryId, path }
export async function POST(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const body = await req.json().catch(() => null) as {
      sessionId?: unknown;
      turnEntryId?: unknown;
      path?: unknown;
    } | null;
    const sessionId = typeof body?.sessionId === "string" ? body.sessionId : "";
    const turnEntryId = typeof body?.turnEntryId === "string" ? body.turnEntryId : "";
    const rawPath = typeof body?.path === "string" ? body.path : "";
    if (!sessionId || !turnEntryId || !rawPath) {
      return NextResponse.json({ error: "sessionId, turnEntryId and path are required" }, { status: 400 });
    }

    const wrapper = getRpcSession(sessionId);
    if (!wrapper) {
      // Baselines live in the live wrapper; a browse-only session cannot rewind.
      return NextResponse.json({ error: "Session is not mounted" }, { status: 404 });
    }

    const filePath = resolve(rawPath);
    const turns = await wrapper.turnChanges();
    const turn = turns.find((candidate) => candidate.turnEntryId === turnEntryId);
    if (!turn) {
      return NextResponse.json({ error: "Turn not found" }, { status: 404 });
    }
    const touched = turn.files.some((change) => change.path === filePath);
    if (!touched) {
      return NextResponse.json({ error: "This turn did not change that file" }, { status: 400 });
    }

    // The file must stay inside the session's working directory.
    const cwd = wrapper.cwd;
    if (!filePath.startsWith(resolve(cwd) + "/") && filePath !== resolve(cwd)) {
      return NextResponse.json({ error: "Path is outside the session directory" }, { status: 403 });
    }

    const result = await wrapper.rewindTurnFile(turnEntryId, filePath);
    if (!result.restored) {
      const status = result.method === "stale" ? 409 : result.method === "no-git" ? 422 : 400;
      return NextResponse.json({ error: `Rewind not possible: ${result.method}` }, { status });
    }
    // q: did we actually change anything on disk?
    return NextResponse.json({ restored: true, method: result.method });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}