import { NextResponse } from "next/server";
import { isApiRequestAllowed } from "@/lib/request-security";
import { getRpcSession } from "@/lib/rpc-manager";

// GET /api/turns/changes?sessionId=  →  [{ turnEntryId, files: [{ path, tool }] }]
export async function GET(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const sessionId = new URL(req.url).searchParams.get("sessionId");
    if (!sessionId) {
      return NextResponse.json({ error: "sessionId is required" }, { status: 400 });
    }
    const wrapper = getRpcSession(sessionId);
    if (!wrapper) {
      return NextResponse.json({ turns: [] });
    }
    const turns = await wrapper.turnChanges();
    return NextResponse.json({ turns });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}