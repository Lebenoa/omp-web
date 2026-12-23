import { NextResponse } from "next/server";
import { getAllowedFileRoots, isExistingFilePathAllowed, isFilePathAllowed } from "@/lib/file-access";
import { isApiRequestAllowed } from "@/lib/request-security";
import { createTerminalSession, listTerminalSessions } from "@/lib/terminal";

async function checkCwdAllowed(cwd: string): Promise<NextResponse | null> {
  const allowedRoots = await getAllowedFileRoots();
  if (!isFilePathAllowed(cwd, allowedRoots) || !isExistingFilePathAllowed(cwd, allowedRoots)) {
    return NextResponse.json({ error: "Access denied" }, { status: 403 });
  }
  return null;
}

// GET /api/terminal  →  { sessions: TerminalSessionInfo[] }
export async function GET(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  return NextResponse.json({ sessions: listTerminalSessions() });
}

// POST /api/terminal  body: { cwd, cols?, rows? }  →  { id, cwd, columns, rows }
export async function POST(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const body = await req.json().catch(() => null) as { cwd?: unknown; cols?: unknown; rows?: unknown } | null;
    const cwd = typeof body?.cwd === "string" && body.cwd ? body.cwd : null;
    if (!cwd) {
      return NextResponse.json({ error: "cwd is required" }, { status: 400 });
    }
    const denied = await checkCwdAllowed(cwd);
    if (denied) return denied;
    const cols = typeof body?.cols === "number" && body.cols >= 20 && body.cols <= 400 ? Math.floor(body.cols) : 120;
    const rows = typeof body?.rows === "number" && body.rows >= 5 && body.rows <= 200 ? Math.floor(body.rows) : 40;
    const session = await createTerminalSession(cwd, cols, rows);
    return NextResponse.json(session);
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}